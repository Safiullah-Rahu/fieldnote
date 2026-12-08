/**
 * Fieldnote's search worker. Everything that touches the model runs here, off the main
 * thread, so typing and scrolling stay smooth on a phone while the model works.
 *
 * Network traffic from this file is limited to downloading the ONNX Runtime (from this
 * site) and the model files (from the Hugging Face Hub). Queries and notes are only ever
 * passed to the model in memory.
 */
import { env, pipeline } from '@huggingface/transformers';
import type { FeatureExtractionPipeline, ProgressInfo } from '@huggingface/transformers';
import {
  MODEL_BYTES_ESTIMATE,
  MODEL_ID,
  type FromWorker,
  type Hit,
  type ExplainRequest,
  type MeaningMap,
  type RuntimeInfo,
  type SearchRequest,
  type ToWorker,
  type Token,
} from './protocol';

const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ToWorker>) => void): void;
};
const post = (message: FromWorker) => scope.postMessage(message);

// Always fetch the model from the Hub; never probe this site for a local copy.
env.allowLocalModels = false;
// Fieldnote downloads and caches the runtime itself (below) so it can report real progress.
env.useWasmCache = false;

const wasm = env.backends.onnx.wasm;
if (wasm) {
  // Multi-threading needs cross-origin isolation, which most static hosts don't provide.
  wasm.numThreads = 1;
  // We are already in a worker; no need for ONNX Runtime to spawn its own proxy.
  wasm.proxy = false;
}

const EMBED_OPTIONS = { pooling: 'mean', normalize: true } as const;
/**
 * Excerpts are embedded one at a time, exactly like the query. The q8 weights quantize
 * activations per call, so batching excerpts together would let one excerpt's vector
 * shift slightly depending on which others shared its batch.
 */
const BATCH_SIZE = 1;
const RUNTIME_WASM = 'ort-wasm-simd-threaded.wasm';
const RUNTIME_MJS = 'ort-wasm-simd-threaded.mjs';
const RUNTIME_CACHE_PREFIX = 'fieldnote-runtime-';

/** The id of the newest search the page has asked for. Older work is dropped. */
let latestId = 0;
/** Searches run one at a time, in order. */
let queue: Promise<void> = Promise.resolve();

scope.addEventListener('message', (event) => {
  const message = event.data;
  if (message?.type === 'search') {
    latestId = message.id;
    queue = queue.then(() => handleSearch(message));
  } else if (message?.type === 'cancel') {
    latestId = message.id;
  } else if (message?.type === 'explain') {
    queue = queue.then(() => handleExplain(message));
  }
});

/* -------------------------------------------------------------------------- */
/* Download progress                                                          */
/* -------------------------------------------------------------------------- */

class DownloadProgress {
  private runtimeLoaded = 0;
  private readonly files = new Map<string, { loaded: number; total: number }>();
  private lastPost = 0;

  constructor(private readonly runtimeBytes: number) {}

  runtime(loaded: number) {
    this.runtimeLoaded = Math.min(loaded, this.runtimeBytes);
    this.post();
  }

  model(info: ProgressInfo) {
    if (!('file' in info)) return;
    const entry = this.files.get(info.file) ?? { loaded: 0, total: 0 };
    if (info.status === 'progress') {
      entry.loaded = info.loaded;
      entry.total = info.total;
    } else if (info.status === 'done' && entry.total > 0) {
      entry.loaded = entry.total;
    }
    this.files.set(info.file, entry);
    this.post();
  }

  post(force = false) {
    const now = performance.now();
    if (!force && now - this.lastPost < 120) return;
    this.lastPost = now;

    let modelLoaded = 0;
    let modelTotal = 0;
    let weightsKnown = false;
    for (const [file, { loaded, total }] of this.files) {
      modelLoaded += loaded;
      modelTotal += total;
      if (file.endsWith('.onnx') && total > 0) weightsKnown = true;
    }
    // Until the weights file reports its size, size the bar with the known file sizes.
    const total = this.runtimeBytes + (weightsKnown ? modelTotal : Math.max(modelTotal, MODEL_BYTES_ESTIMATE));
    post({
      type: 'download',
      id: latestId,
      loaded: this.runtimeLoaded + modelLoaded,
      total,
      exact: weightsKnown,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* ONNX Runtime (served by this site)                                         */
/* -------------------------------------------------------------------------- */

let runtimeLoaded = false;

/** Every WebAssembly module starts with "\0asm". Anything else (an HTML error page) is refused. */
function isWasm(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  return head.length === 4 && head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d;
}

async function readWithProgress(response: Response, onBytes: (loaded: number) => void): Promise<ArrayBuffer> {
  if (!response.body) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onBytes(loaded);
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

async function openRuntimeCache(version: string): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const name = RUNTIME_CACHE_PREFIX + version;
    // Remove runtimes left behind by older versions of Fieldnote.
    for (const key of await caches.keys()) {
      if (key.startsWith(RUNTIME_CACHE_PREFIX) && key !== name) await caches.delete(key);
    }
    return await caches.open(name);
  } catch {
    return null;
  }
}

async function loadRuntime(runtime: RuntimeInfo, progress: DownloadProgress) {
  const wasmUrl = new URL(RUNTIME_WASM, runtime.baseUrl).href;
  const mjsUrl = new URL(RUNTIME_MJS, runtime.baseUrl).href;
  const cache = await openRuntimeCache(runtime.version);

  let bytes: ArrayBuffer | null = null;
  const cached = await cache?.match(wasmUrl).catch(() => undefined);
  if (cached) {
    bytes = await cached.arrayBuffer().catch(() => null);
    if (bytes && !isWasm(bytes)) {
      bytes = null;
      await cache?.delete(wasmUrl).catch(() => undefined);
    }
  }

  if (!bytes) {
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error(`The runtime download failed (HTTP ${response.status}).`);
    bytes = await readWithProgress(response, (loaded) => progress.runtime(loaded));
    if (!isWasm(bytes)) throw new Error('The runtime download returned something other than WebAssembly.');
    if (cache) {
      const copy = new Response(bytes.slice(0), { headers: { 'Content-Type': 'application/wasm' } });
      await cache.put(wasmUrl, copy).catch(() => undefined);
    }
  }

  progress.runtime(runtime.wasmBytes);
  if (wasm) {
    wasm.wasmBinary = bytes;
    wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl };
  }
  runtimeLoaded = true;
}

/* -------------------------------------------------------------------------- */
/* Model                                                                      */
/* -------------------------------------------------------------------------- */

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;
let readyAnnounced = false;

function getExtractor(runtime: RuntimeInfo): Promise<FeatureExtractionPipeline> {
  extractorPromise ??= (async () => {
    const progress = new DownloadProgress(runtime.wasmBytes);
    progress.post(true);
    if (runtimeLoaded) progress.runtime(runtime.wasmBytes);
    else await loadRuntime(runtime, progress);

    const extractor = await pipeline('feature-extraction', MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: ProgressInfo) => progress.model(info),
    });
    progress.post(true);
    return extractor;
  })().catch((error: unknown) => {
    // Forget the failed attempt so "Try again" starts a fresh download.
    extractorPromise = null;
    throw error;
  });
  return extractorPromise;
}

/* -------------------------------------------------------------------------- */
/* Search                                                                     */
/* -------------------------------------------------------------------------- */

interface CorpusEmbeddings {
  version: number;
  size: number;
  /** How many excerpts have been embedded so far (a superseded search can stop part-way). */
  filled: number;
  dim: number;
  /** Row-major, one unit-length vector per excerpt. */
  vectors: Float32Array;
  /** Computed once all excerpts are embedded. */
  map: MeaningMap | null;
}

/**
 * Projects the excerpt vectors onto their first two principal components, found by power
 * iteration with deflation on the centred vectors. Deterministic for a given collection.
 */
function meaningMap(vectors: Float32Array, n: number, dim: number): MeaningMap {
  if (n < 2 || dim === 0) return { points: Array.from({ length: n }, () => [0, 0]), explained: 1 };

  const centred = new Float64Array(n * dim);
  const mean = new Float64Array(dim);
  for (let r = 0; r < n; r++) for (let d = 0; d < dim; d++) mean[d] += vectors[r * dim + d] / n;
  let totalVariance = 0;
  for (let r = 0; r < n; r++) {
    for (let d = 0; d < dim; d++) {
      const value = vectors[r * dim + d] - mean[d];
      centred[r * dim + d] = value;
      totalVariance += value * value;
    }
  }

  const axes: Float64Array[] = [];
  const projections: Float64Array[] = [];
  let captured = 0;
  for (let k = 0; k < 2; k++) {
    let axis = new Float64Array(dim);
    for (let d = 0; d < dim; d++) axis[d] = Math.sin((d + 1) * 12.9898 + k * 78.233);
    const scores = new Float64Array(n);
    let empty = false;
    for (let iteration = 0; iteration < 200; iteration++) {
      for (let r = 0; r < n; r++) {
        let dot = 0;
        for (let d = 0; d < dim; d++) dot += centred[r * dim + d] * axis[d];
        scores[r] = dot;
      }
      const next = new Float64Array(dim);
      for (let r = 0; r < n; r++) {
        const weight = scores[r];
        for (let d = 0; d < dim; d++) next[d] += centred[r * dim + d] * weight;
      }
      for (const previous of axes) {
        let overlap = 0;
        for (let d = 0; d < dim; d++) overlap += next[d] * previous[d];
        for (let d = 0; d < dim; d++) next[d] -= overlap * previous[d];
      }
      let norm = 0;
      for (let d = 0; d < dim; d++) norm += next[d] * next[d];
      norm = Math.sqrt(norm);
      if (norm < 1e-12) {
        // Nothing left to explain in this direction (e.g. two notes, or identical lines).
        empty = true;
        break;
      }
      let change = 0;
      for (let d = 0; d < dim; d++) {
        next[d] /= norm;
        change = Math.max(change, Math.abs(next[d] - axis[d]));
      }
      axis = next;
      if (change < 1e-9) break;
    }
    if (empty) axis.fill(0);
    const projection = new Float64Array(n);
    for (let r = 0; r < n; r++) {
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += centred[r * dim + d] * axis[d];
      projection[r] = dot;
      captured += dot * dot;
    }
    // A component's sign is arbitrary: point it so the largest projection is positive.
    let extreme = 0;
    for (let r = 0; r < n; r++) if (Math.abs(projection[r]) > Math.abs(extreme)) extreme = projection[r];
    if (extreme < 0) for (let r = 0; r < n; r++) projection[r] = -projection[r];
    axes.push(axis);
    projections.push(projection);
  }

  const scale = (values: Float64Array) => {
    let max = 0;
    for (const value of values) max = Math.max(max, Math.abs(value));
    return max > 1e-9 ? max : 1;
  };
  const sx = scale(projections[0]);
  const sy = scale(projections[1]);
  return {
    points: Array.from({ length: n }, (_, r) => [projections[0][r] / sx, projections[1][r] / sy]),
    explained: totalVariance > 0 ? Math.min(1, captured / totalVariance) : 1,
  };
}

let corpus: CorpusEmbeddings | null = null;
/** The sample collection, kept for the explainer when the search corpus is someone's own notes. */
let sampleCorpus: CorpusEmbeddings | null = null;

function emptyCorpus(version: number, size: number): CorpusEmbeddings {
  return { version, size, filled: 0, dim: 0, vectors: new Float32Array(0), map: null };
}

/** Embeds the remaining excerpts of `target`, one at a time, until done or `stop()` says so. */
async function embedCorpus(
  extractor: FeatureExtractionPipeline,
  target: CorpusEmbeddings,
  texts: string[],
  stop: () => boolean,
  onProgress?: (done: number) => void,
) {
  while (target.filled < target.size) {
    if (stop()) return;
    const batch = texts.slice(target.filled, target.filled + BATCH_SIZE);
    const output = await extractor(batch, EMBED_OPTIONS);
    const [rows, dim] = output.dims as [number, number];
    if (target.dim === 0) {
      target.dim = dim;
      target.vectors = new Float32Array(target.size * dim);
    }
    target.vectors.set(output.data as Float32Array, target.filled * dim);
    target.filled += rows;
    onProgress?.(target.filled);
  }
}

function describe(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

async function handleSearch(request: SearchRequest) {
  const { id } = request;
  if (id !== latestId) return; // A newer search arrived before this one started.

  let extractor: FeatureExtractionPipeline;
  try {
    extractor = await getExtractor(request.runtime);
  } catch (error) {
    post({ type: 'error', id, stage: 'load', message: describe(error) });
    return;
  }
  if (!readyAnnounced) {
    readyAnnounced = true;
    post({ type: 'model-ready', id: latestId });
  }
  if (id !== latestId) return;

  try {
    const started = performance.now();
    const { texts, version } = request.corpus;

    // Excerpt embeddings are reused across searches and rebuilt only when the notes change.
    if (!corpus || corpus.version !== version) corpus = emptyCorpus(version, texts.length);
    const target = corpus;
    if (target.filled < target.size) {
      post({ type: 'reading', id, done: target.filled, total: target.size });
      // A newer search will pick up where this one stopped.
      await embedCorpus(extractor, target, texts, () => id !== latestId, (done) =>
        post({ type: 'reading', id, done, total: target.size }),
      );
    }
    if (id !== latestId || target.filled < target.size) return;
    target.map ??= meaningMap(target.vectors, target.size, target.dim);

    post({ type: 'searching', id });
    const queryOutput = await extractor(request.query, EMBED_OPTIONS);
    const queryVector = queryOutput.data as Float32Array;
    const dim = queryVector.length;

    // Both sides are unit length, so the dot product is the cosine similarity.
    const scores = new Float32Array(target.size);
    for (let row = 0; row < target.size; row++) {
      const offset = row * dim;
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += queryVector[d] * target.vectors[offset + d];
      scores[row] = dot;
    }
    const ranked = Array.from({ length: target.size }, (_, index) => index).sort(
      (a, b) => scores[b] - scores[a] || a - b,
    );
    const hits: Hit[] = ranked.slice(0, request.topK).map((index) => ({ index, score: scores[index] }));

    post({
      type: 'results',
      id,
      corpusVersion: version,
      hits,
      scores: Array.from(scores),
      map: target.map,
      total: target.size,
      ms: Math.round(performance.now() - started),
    });
  } catch (error) {
    post({ type: 'error', id, stage: 'search', message: describe(error) });
  }
}

function tokens(extractor: FeatureExtractionPipeline, text: string): Token[] {
  const pieces = extractor.tokenizer.tokenize(text, { add_special_tokens: true });
  const ids = extractor.tokenizer.convert_tokens_to_ids(pieces);
  return pieces.map((piece, index) => ({ text: piece, id: Number(ids[index]) }));
}

/** Works out the explainer's numbers. Only runs once the model is already loaded. */
async function handleExplain(request: ExplainRequest) {
  if (!extractorPromise || !readyAnnounced) return;
  try {
    const extractor = await extractorPromise;
    const { version, texts } = request.corpus;
    // Reuse the search's excerpt vectors when they are the sample notes.
    let samples = corpus && corpus.version === version && corpus.filled === corpus.size ? corpus : sampleCorpus;
    if (!samples || samples.version !== version) samples = sampleCorpus = emptyCorpus(version, texts.length);
    // Yield to any search the page asks for meanwhile; the explainer can wait.
    const idleAt = latestId;
    const searchWaiting = () => latestId !== idleAt;
    await embedCorpus(extractor, samples, texts, searchWaiting);
    if (samples.filled < samples.size) {
      queue = queue.then(() => handleExplain(request));
      return;
    }

    // One at a time: the ONNX session runs a single inference at once.
    const a = await extractor(request.question, EMBED_OPTIONS);
    const b = await extractor(request.excerpt, EMBED_OPTIONS);
    const va = Array.from(a.data as Float32Array);
    const vb = Array.from(b.data as Float32Array);
    let cosine = 0;
    for (let d = 0; d < va.length; d++) cosine += va[d] * vb[d];

    const dim = samples.dim;
    const scores = Array.from({ length: samples.size }, (_, row) => {
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += va[d] * samples.vectors[row * dim + d];
      return dot;
    });

    post({
      type: 'explain',
      id: request.id,
      tokens: [tokens(extractor, request.question), tokens(extractor, request.excerpt)],
      vocabSize: extractor.tokenizer.get_vocab().size,
      vectors: [va, vb],
      cosine,
      scores,
    });
  } catch {
    // The explainer simply keeps its resting picture.
  }
}
