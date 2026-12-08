import { useCallback, useEffect, useRef, useState } from 'react';
import type { Collection } from '../data/sampleNotes';
import type {
  CancelRequest,
  ExplainRequest,
  Explanation,
  FromWorker,
  Hit,
  MeaningMap,
  RuntimeInfo,
  SearchRequest,
} from './protocol';

export const TOP_K = 3;

/** Automatic attempts after a failed download, before "Try again" is offered. */
const AUTO_RETRIES = 3;
const RETRY_DELAYS_MS = [800, 2000, 4000];
/** A download that sends no bytes for this long is treated as a dropped connection. */
const STALL_MS = 45_000;

export type EngineStatus =
  | { phase: 'idle' }
  | {
      phase: 'downloading';
      loaded: number;
      total: number;
      exact: boolean;
      /** Set while Fieldnote tries again by itself after a dropped connection. */
      retry?: { attempt: number; of: number };
    }
  | { phase: 'reading'; done: number; total: number }
  /** `quiet` searches come from typing; they are quick and show no progress panel. */
  | { phase: 'searching'; quiet: boolean }
  | { phase: 'done' }
  | { phase: 'error'; stage: 'load' | 'search' | 'worker'; message: string };

/** What the masthead shows about the model, whatever the latest search is doing. */
export type ModelState =
  | { state: 'cold' }
  | { state: 'downloading'; fraction: number | null }
  | { state: 'ready' }
  | { state: 'failed' };

export interface ResultSet {
  id: number;
  query: string;
  collectionVersion: number;
  hits: Hit[];
  /** Cosine similarity of the query with every excerpt, in collection order. */
  scores: number[];
  map: MeaningMap;
  /** Number of excerpts that were searched. */
  total: number;
  ms: number;
  /** True when the search ran while typing rather than on submit. */
  live: boolean;
}

interface PendingSearch {
  id: number;
  query: string;
  collection: Collection;
  live: boolean;
}

interface DownloadState {
  loaded: number;
  total: number;
  exact: boolean;
}

function runtimeInfo(): RuntimeInfo {
  return {
    baseUrl: new URL(`${import.meta.env.BASE_URL}ort/`, document.baseURI).href,
    version: __ORT_VERSION__,
    wasmBytes: __ORT_WASM_BYTES__,
  };
}

/**
 * Owns the search worker. The worker (and with it the model) is only created on the
 * first search. Only the most recently submitted query may update the status or results.
 *
 * A failed or stalled download throws the whole worker away: ONNX Runtime cannot recover
 * inside a worker once its backend failed to start. Files that did arrive stay in the
 * browser cache, so the next worker only fetches what is missing.
 */
export function useSemanticSearch() {
  const workerRef = useRef<Worker | null>(null);
  const latestRef = useRef<PendingSearch | null>(null);
  const nextIdRef = useRef(0);
  const attemptRef = useRef(0);
  const retryTimerRef = useRef<number | undefined>(undefined);
  const stallTimerRef = useRef<number | undefined>(undefined);
  const modelReadyRef = useRef(false);
  const [status, setStatus] = useState<EngineStatus>({ phase: 'idle' });
  const [results, setResults] = useState<ResultSet | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [download, setDownload] = useState<DownloadState | null>(null);
  const [failed, setFailed] = useState(false);
  const explainIdRef = useRef(0);
  const explainWaitersRef = useRef(new Map<number, (explanation: Explanation) => void>());

  const discardWorker = useCallback(() => {
    window.clearTimeout(stallTimerRef.current);
    workerRef.current?.terminate();
    workerRef.current = null;
    explainWaitersRef.current.clear();
  }, []);

  // `send` and `fail` call each other through refs so the callbacks stay stable.
  const sendRef = useRef<(pending: PendingSearch) => void>(() => undefined);
  const failRef = useRef<(stage: 'load' | 'search' | 'worker', message: string) => void>(() => undefined);

  const armStallTimer = useCallback(() => {
    window.clearTimeout(stallTimerRef.current);
    if (modelReadyRef.current) return;
    stallTimerRef.current = window.setTimeout(() => {
      if (latestRef.current) failRef.current('load', 'The download stopped receiving data.');
      else {
        // Nobody is waiting for this download any more: drop it quietly.
        discardWorker();
        setDownload(null);
      }
    }, STALL_MS);
  }, [discardWorker]);

  const handleMessage = useCallback(
    (event: MessageEvent<FromWorker>) => {
      const message = event.data;
      if (message.type === 'model-ready') {
        window.clearTimeout(stallTimerRef.current);
        modelReadyRef.current = true;
        attemptRef.current = 0;
        setModelReady(true);
        setFailed(false);
        return;
      }
      if (message.type === 'explain') {
        const resolve = explainWaitersRef.current.get(message.id);
        explainWaitersRef.current.delete(message.id);
        const { type: _type, id: _id, ...explanation } = message;
        resolve?.(explanation);
        return;
      }
      if (message.type === 'download') {
        armStallTimer();
        setDownload({ loaded: message.loaded, total: message.total, exact: message.exact });
      }
      const latest = latestRef.current;
      if (!latest || message.id !== latest.id) return; // Stale: a newer query was submitted.

      switch (message.type) {
        case 'download':
          setStatus({ phase: 'downloading', loaded: message.loaded, total: message.total, exact: message.exact });
          break;
        case 'reading':
          setStatus({ phase: 'reading', done: message.done, total: message.total });
          break;
        case 'searching':
          setStatus({ phase: 'searching', quiet: latest.live });
          break;
        case 'results':
          setResults({
            id: message.id,
            query: latest.query,
            collectionVersion: message.corpusVersion,
            hits: message.hits,
            scores: message.scores,
            map: message.map,
            total: message.total,
            ms: message.ms,
            live: latest.live,
          });
          setStatus({ phase: 'done' });
          break;
        case 'error':
          failRef.current(message.stage, message.message);
          break;
      }
    },
    [armStallTimer],
  );

  const getWorker = useCallback(() => {
    if (!workerRef.current) {
      const worker = new Worker(new URL('./search.worker.ts', import.meta.url), {
        type: 'module',
        name: 'fieldnote-search',
      });
      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', (event) => {
        event.preventDefault();
        if (workerRef.current !== worker) return;
        failRef.current('worker', event.message || 'The search worker stopped unexpectedly.');
      });
      workerRef.current = worker;
    }
    return workerRef.current;
  }, [handleMessage]);

  sendRef.current = (pending: PendingSearch) => {
    const request: SearchRequest = {
      type: 'search',
      id: pending.id,
      query: pending.query,
      corpus: { version: pending.collection.version, texts: pending.collection.notes.map((note) => note.text) },
      topK: TOP_K,
      runtime: runtimeInfo(),
    };
    try {
      getWorker().postMessage(request);
      if (!modelReadyRef.current) armStallTimer();
    } catch (error) {
      failRef.current('worker', error instanceof Error ? error.message : String(error));
    }
  };

  failRef.current = (stage, message) => {
    discardWorker();
    const latest = latestRef.current;
    const loading = !modelReadyRef.current && stage !== 'search';
    if (latest && loading && attemptRef.current < AUTO_RETRIES) {
      const attempt = ++attemptRef.current;
      setStatus((current) => ({
        phase: 'downloading',
        loaded: current.phase === 'downloading' ? current.loaded : 0,
        total: current.phase === 'downloading' ? current.total : 0,
        exact: current.phase === 'downloading' ? current.exact : false,
        retry: { attempt: attempt + 1, of: AUTO_RETRIES + 1 },
      }));
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        if (latestRef.current === latest) sendRef.current(latest);
      }, RETRY_DELAYS_MS[attempt - 1] ?? 2000);
      return;
    }
    setDownload(null);
    if (loading) setFailed(true);
    if (latest) setStatus({ phase: 'error', stage, message });
  };

  const search = useCallback(
    (query: string, collection: Collection, options: { live?: boolean } = {}) => {
      const id = ++nextIdRef.current;
      const pending: PendingSearch = { id, query, collection, live: options.live ?? false };
      latestRef.current = pending;
      attemptRef.current = 0;
      window.clearTimeout(retryTimerRef.current);
      setStatus((current) => {
        // With the model loaded, the worker says at once whether it is reading or searching.
        if (modelReadyRef.current) return current.phase === 'error' ? { phase: 'idle' } : current;
        // Keep showing download progress if a download is already under way.
        return current.phase === 'downloading' ? current : { phase: 'downloading', loaded: 0, total: 0, exact: false };
      });
      sendRef.current(pending);
    },
    [],
  );

  /** Runs the last submitted search again in a fresh worker, e.g. after a failed download. */
  const retry = useCallback(() => {
    const latest = latestRef.current;
    if (!latest) return;
    discardWorker();
    attemptRef.current = 0;
    window.clearTimeout(retryTimerRef.current);
    search(latest.query, latest.collection, { live: latest.live });
  }, [discardWorker, search]);

  /** Forgets results and cancels any search in flight. A download already under way continues. */
  const reset = useCallback(() => {
    latestRef.current = null;
    const id = ++nextIdRef.current;
    window.clearTimeout(retryTimerRef.current);
    const cancel: CancelRequest = { type: 'cancel', id };
    workerRef.current?.postMessage(cancel);
    setResults(null);
    setStatus({ phase: 'idle' });
  }, []);

  /**
   * Works out the explainer's numbers with the already-loaded model (never starts a
   * download). Resolves with word pieces, both vectors and the sample ranking.
   */
  const explain = useCallback(
    (question: string, excerpt: string, collection: Collection) =>
      new Promise<Explanation>((resolve) => {
        const worker = workerRef.current;
        if (!worker || !modelReadyRef.current) return;
        const id = ++explainIdRef.current;
        explainWaitersRef.current.set(id, resolve);
        const request: ExplainRequest = {
          type: 'explain',
          id,
          question,
          excerpt,
          corpus: { version: collection.version, texts: collection.notes.map((note) => note.text) },
        };
        worker.postMessage(request);
      }),
    [],
  );

  useEffect(
    () => () => {
      window.clearTimeout(retryTimerRef.current);
      discardWorker();
    },
    [discardWorker],
  );

  const model: ModelState = modelReady
    ? { state: 'ready' }
    : download
      ? { state: 'downloading', fraction: download.total > 0 ? Math.min(1, download.loaded / download.total) : null }
      : failed
        ? { state: 'failed' }
        : { state: 'cold' };

  return { status, results, modelReady, model, search, retry, reset, explain };
}
