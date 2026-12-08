/** Messages exchanged between the page and the search worker. Text never leaves the device. */

export const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
export const MODEL_CARD_URL = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2';

/**
 * Sum of the files transformers.js fetches for this model with q8 weights
 * (onnx/model_quantized.onnx, tokenizer.json, config.json, tokenizer_config.json).
 * Only used to size the progress bar until the real totals arrive from the network.
 */
export const MODEL_BYTES_ESTIMATE = 22_972_370 + 711_661 + 650 + 366;

export interface RuntimeInfo {
  /** Absolute URL of the folder that holds the ONNX Runtime files. */
  baseUrl: string;
  version: string;
  wasmBytes: number;
}

export interface SearchRequest {
  type: 'search';
  id: number;
  query: string;
  corpus: { version: number; texts: string[] };
  topK: number;
  runtime: RuntimeInfo;
}

/**
 * Everything "How search works" shows about its sample question, computed with the real
 * model: word pieces, both vectors, and the question's score against every sample excerpt.
 * Only sent once the model is loaded.
 */
export interface ExplainRequest {
  type: 'explain';
  id: number;
  question: string;
  excerpt: string;
  /** The sample collection, so the explainer can rank all of it. */
  corpus: { version: number; texts: string[] };
}

/** Drops any search in flight (its answer would be ignored anyway). */
export interface CancelRequest {
  type: 'cancel';
  id: number;
}

export type ToWorker = SearchRequest | ExplainRequest | CancelRequest;

/** One word piece as the model's tokenizer sees it. */
export interface Token {
  text: string;
  id: number;
}

export interface Explanation {
  tokens: [Token[], Token[]];
  /** How many word pieces the tokenizer knows. */
  vocabSize: number;
  vectors: [number[], number[]];
  cosine: number;
  /** Cosine similarity of the question with each sample excerpt, in collection order. */
  scores: number[];
}

export interface Hit {
  /** Index of the excerpt in the corpus that was sent with the request. */
  index: number;
  /** Dot product of two unit-length vectors, i.e. cosine similarity. */
  score: number;
}

/**
 * A flat picture of the collection: each excerpt's embedding projected onto the two
 * directions along which the excerpts differ most (principal component analysis).
 * It is for orientation only; rankings always use the full 384-number vectors.
 */
export interface MeaningMap {
  /** One [x, y] per excerpt, each coordinate scaled to the range -1..1. */
  points: [number, number][];
  /** Share of the excerpts' spread (variance) the two directions capture, 0..1. */
  explained: number;
}

export type FromWorker =
  | { type: 'download'; id: number; loaded: number; total: number; exact: boolean }
  | { type: 'model-ready'; id: number }
  | { type: 'reading'; id: number; done: number; total: number }
  | { type: 'searching'; id: number }
  | {
      type: 'results';
      id: number;
      corpusVersion: number;
      hits: Hit[];
      /** Cosine similarity of the query with every excerpt, in collection order. */
      scores: number[];
      map: MeaningMap;
      total: number;
      ms: number;
    }
  | ({ type: 'explain'; id: number } & Explanation)
  | { type: 'error'; id: number; stage: 'load' | 'search'; message: string };
