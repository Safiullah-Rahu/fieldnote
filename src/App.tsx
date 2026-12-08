import { AnimatePresence, motion, preloadFeatures, useReducedMotion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import {
  EXAMPLE_QUERIES,
  INITIAL_QUERY,
  MAX_MY_NOTES,
  MY_NOTES_LABEL,
  SAMPLE_LABEL,
  SAMPLE_NOTES,
  parseMyNotes,
  type Collection,
} from './data/sampleNotes';
import { useSemanticSearch } from './search/useSemanticSearch';
import { MODEL_CARD_URL } from './search/protocol';
import { StatusPanel } from './components/StatusPanel';
import { ResultsList, ResultsPlaceholder } from './components/ResultsList';
import { ModelChip } from './components/ModelChip';
import { MyNotesPanel } from './components/MyNotesPanel';
import { CollectionDialog, type CollectionView } from './components/CollectionDialog';
import { HowItWorks } from './components/HowItWorks';
import { Headline } from './components/Headline';
import { MeaningMap } from './components/MeaningMap';
import { Ambience, useReadingLamp } from './components/Ambience';
import { useTypewriter } from './hooks/useTypewriter';
import { EASE_IN, EASE_OUT } from './motion/tokens';

const MY_NOTES_PANEL_ID = 'my-notes';
/** Live search waits for a pause in typing, and for a few characters. */
const LIVE_DELAY_MS = 380;
const LIVE_MIN_CHARS = 3;

function sampleCollection(version: number): Collection {
  return { kind: 'sample', label: SAMPLE_LABEL, notes: SAMPLE_NOTES, version };
}
/** Used by the explainer while someone's own notes are loaded (version 0 is never searched). */
const SAMPLE_FOR_EXPLAINER = sampleCollection(0);

/** One rising step in the opening sequence. */
const rise = {
  hidden: { opacity: 0, y: 18 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.9, ease: EASE_OUT } },
};

interface Ghost {
  key: number;
  text: string;
  from: DOMRect;
  dx: number;
  dy: number;
}

/** Restarts a CSS ink ripple from the point where a button was pressed. */
function ripple(event: PointerEvent<HTMLButtonElement>) {
  const button = event.currentTarget;
  const rect = button.getBoundingClientRect();
  button.style.setProperty('--ripple-x', `${event.clientX - rect.left}px`);
  button.style.setProperty('--ripple-y', `${event.clientY - rect.top}px`);
  button.classList.remove('is-rippling');
  void button.offsetWidth;
  button.classList.add('is-rippling');
}

export default function App() {
  const engine = useSemanticSearch();
  const reduce = useReducedMotion();
  const versionRef = useRef(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const demoRef = useRef<HTMLDivElement>(null);
  const spreadRef = useRef<HTMLDivElement>(null);
  const myNotesToggleRef = useRef<HTMLButtonElement>(null);
  /** The last query sent to the engine, so live search never repeats it. */
  const lastSentRef = useRef<{ text: string; version: number } | null>(null);
  useReadingLamp(spreadRef);

  const typewriter = useTypewriter(INITIAL_QUERY);
  const query = typewriter.value;
  const setQuery = typewriter.setValue;
  const [queryError, setQueryError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [collection, setCollection] = useState<Collection>(() => sampleCollection(versionRef.current));
  const [myNotesOpen, setMyNotesOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [skippedLines, setSkippedLines] = useState(0);
  const [view, setView] = useState<CollectionView>({ open: false });
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [receive, setReceive] = useState(0);
  /** The excerpt (collection index) highlighted in both the results and the map. */
  const [linked, setLinked] = useState<number | null>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  // The opening page turn plays once; afterwards the element is removed, so a later resize
  // across the desktop breakpoint can't replay it.
  const [pageTurned, setPageTurned] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setPageTurned(true), 2600);
    return () => window.clearTimeout(timer);
  }, []);

  // Layout animations load on demand; fetch them now so the first re-ranking is animated.
  useEffect(() => {
    void preloadFeatures();
  }, []);

  const runSearch = useCallback(
    (raw: string, target: Collection) => {
      lastSentRef.current = { text: raw.trim(), version: target.version };
      const trimmed = raw.trim();
      if (!trimmed) {
        setQueryError('Type a few words about the quote you’re looking for.');
        setNotice('Type a few words about the quote you’re looking for.');
        inputRef.current?.focus();
        return;
      }
      if (target.notes.length === 0) {
        setQueryError(null);
        setNotice('There are no notes to search yet. Paste some notes or restore the sample interviews.');
        return;
      }
      setQueryError(null);
      setNotice(null);
      engine.search(trimmed, target);
    },
    [engine],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    typewriter.complete();
    runSearch(typewriter.typing ? INITIAL_QUERY : query, collection);
  };

  const handleExample = (example: string, event: MouseEvent<HTMLButtonElement>) => {
    typewriter.complete();
    const input = inputRef.current;
    if (!reduce && input) {
      // A copy of the chip glides into the search field as the field takes its words.
      const from = event.currentTarget.getBoundingClientRect();
      const to = input.getBoundingClientRect();
      setGhost({
        key: Date.now(),
        text: example,
        from,
        dx: to.left + 14 - from.left,
        dy: to.top + (to.height - from.height) / 2 - from.top,
      });
      setReceive((n) => n + 1);
    }
    setQuery(example);
    runSearch(example, collection);
  };

  const replaceCollection = (next: Collection) => {
    engine.reset();
    setCollection(next);
    setView({ open: false });
  };

  const applyMyNotes = () => {
    const { notes, skipped } = parseMyNotes(draft);
    if (notes.length === 0) {
      setDraftError('Paste at least one line of notes first. Blank lines are skipped.');
      return;
    }
    setDraftError(null);
    setSkippedLines(skipped);
    versionRef.current += 1;
    const next: Collection = { kind: 'mine', label: MY_NOTES_LABEL, notes, version: versionRef.current };
    replaceCollection(next);
    // Fold the panel away so the results sit right under the search box; the draft is kept.
    setMyNotesOpen(false);
    inputRef.current?.focus();
    if (query.trim()) {
      runSearch(query, next);
    } else {
      setNotice(`Loaded ${notes.length} of your notes. Type what you’re looking for, then choose Find quotes.`);
    }
  };

  const restoreSamples = () => {
    versionRef.current += 1;
    const next = sampleCollection(versionRef.current);
    replaceCollection(next);
    setDraftError(null);
    setSkippedLines(0);
    // The button that was pressed goes away with "your notes"; keep the keyboard nearby.
    inputRef.current?.focus();
    if (query.trim() && engine.modelReady) {
      runSearch(query, next);
    } else {
      setNotice('Restored the sample interviews.');
    }
  };

  const openCollection = (focusId?: string, rank?: number) => setView({ open: true, focusId, rank });
  const closeCollection = useCallback(() => setView((current) => ({ ...current, open: false })), []);

  const tryFromExplainer = (example: string) => {
    typewriter.complete();
    setQuery(example);
    if (collection.kind !== 'sample') {
      versionRef.current += 1;
      const next = sampleCollection(versionRef.current);
      replaceCollection(next);
      runSearch(example, next);
    } else {
      runSearch(example, collection);
    }
    demoRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const results =
    engine.results && engine.results.collectionVersion === collection.version ? engine.results : null;

  // Once the model is loaded, results follow the words as they are typed.
  const { modelReady, search } = engine;
  const typing = typewriter.typing;
  useEffect(() => {
    if (!modelReady || typing) return;
    const trimmed = query.trim();
    if (trimmed.length < LIVE_MIN_CHARS || collection.notes.length === 0) return;
    const timer = window.setTimeout(() => {
      const last = lastSentRef.current;
      if (last && last.text === trimmed && last.version === collection.version) return;
      lastSentRef.current = { text: trimmed, version: collection.version };
      setNotice(null);
      search(trimmed, collection, { live: true });
    }, LIVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, collection, modelReady, typing, search]);

  // A finished search replaces any earlier hint, so its result is the one announced.
  useEffect(() => {
    if (engine.status.phase === 'done') setNotice(null);
  }, [engine.status.phase]);

  // A highlighted excerpt that is no longer shown is forgotten.
  useEffect(() => setLinked(null), [results?.id]);

  const retry = () => {
    engine.retry();
    // The alert goes away with this button; keep the keyboard in the search form.
    inputRef.current?.focus();
  };

  const doneMessage = useMemo(() => {
    if (!results) return '';
    const n = results.hits.length;
    return `${n} closest passage${n === 1 ? '' : 's'} for “${results.query}”.`;
  }, [results]);

  const { status } = engine;
  const count = collection.notes.length;
  const browseLabel = collection.kind === 'sample' ? 'Browse sample notes' : 'Browse your notes';
  const showModelNote = !engine.modelReady && status.phase !== 'downloading';

  return (
    <>
      <Ambience />

      <a className="skip-link" href="#query">
        Skip to search
      </a>

      <motion.header
        className="masthead"
        data-scrolled={scrolled || undefined}
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.1 }}
      >
        <div className="masthead-inner">
          <a className="wordmark" href="#top" aria-label="Fieldnote, back to top">
            <span className="wordmark-mark" aria-hidden="true" />
            Fieldnote
          </a>
          <div className="masthead-end">
            <ModelChip model={engine.model} />
            <nav aria-label="Page">
              <a className="masthead-link" href="#how">
                <span className="masthead-link-long">How search works</span>
                <span className="masthead-link-short">How it works</span>
              </a>
            </nav>
          </div>
        </div>
      </motion.header>

      <main id="top">
        <motion.div
          ref={spreadRef}
          className="spread"
          initial={{ opacity: 0, y: 36, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1.15, ease: EASE_OUT }}
        >
          {!pageTurned && (
            <span className="page-turn" aria-hidden="true" onAnimationEnd={() => setPageTurned(true)} />
          )}
          <span className="lamp" aria-hidden="true" />

          <hgroup className="intro">
            <Headline />
            <motion.p
              className="lede"
              initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 1, ease: EASE_OUT, delay: 0.95 }}
            >
              Search interview notes in your own words. Fieldnote brings the closest passages back to the surface.
            </motion.p>
          </hgroup>

          <motion.div
            className="demo"
            ref={demoRef}
            initial="hidden"
            animate="shown"
            variants={{ shown: { transition: { staggerChildren: 0.1, delayChildren: 0.55 } } }}
          >
            <motion.form role="search" className="search" onSubmit={handleSubmit} noValidate variants={rise}>
              <div className="search-label-row">
                <label htmlFor="query" className="search-label">
                  What are you looking for?
                </label>
                <div className="quiet-controls">
                  <button type="button" className="quiet-button" onClick={() => openCollection()}>
                    {browseLabel}
                  </button>
                  <button
                    ref={myNotesToggleRef}
                    type="button"
                    className="quiet-button"
                    aria-expanded={myNotesOpen}
                    aria-controls={MY_NOTES_PANEL_ID}
                    onClick={() => setMyNotesOpen((open) => !open)}
                  >
                    Use my notes
                  </button>
                </div>
              </div>

              <div className="search-row">
                <div className="search-field" data-typing={typewriter.typing || undefined}>
                  <input
                    ref={inputRef}
                    id="query"
                    name="query"
                    type="text"
                    className={`search-input${receive ? (receive % 2 ? ' receive-a' : ' receive-b') : ''}`}
                    value={query}
                    autoComplete="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    aria-invalid={queryError ? true : undefined}
                    aria-describedby={queryError ? 'query-scope query-error' : 'query-scope'}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      if (queryError) setQueryError(null);
                    }}
                  />
                  {typewriter.typing && (
                    <span className="type-caret-track" aria-hidden="true">
                      <span className="type-caret-mirror">{query}</span>
                      <span className="type-caret" />
                    </span>
                  )}
                  <span className="search-field-glow" aria-hidden="true" />
                </div>
                <button type="submit" className="button button-primary" onPointerDown={ripple}>
                  Find quotes
                </button>
              </div>

              <AnimatePresence initial={false}>
                {queryError && (
                  <motion.p
                    id="query-error"
                    className="field-error"
                    initial={{ opacity: 0, height: 0, x: -6 }}
                    animate={{ opacity: 1, height: 'auto', x: [0, -5, 4, -2, 0] }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.4, ease: EASE_OUT }}
                  >
                    {queryError}
                  </motion.p>
                )}
              </AnimatePresence>

              <p id="query-scope" className="scope">
                Searching <strong>{collection.label}</strong> · {count} excerpt{count === 1 ? '' : 's'}
                {engine.modelReady && <span className="scope-live"> · results follow your typing</span>}
                {collection.kind === 'mine' && skippedLines > 0 && (
                  <> (only the first {MAX_MY_NOTES} lines; {skippedLines} skipped)</>
                )}
                {collection.kind === 'mine' && (
                  <>
                    {' · '}
                    <button type="button" className="text-button" onClick={restoreSamples}>
                      Restore sample notes
                    </button>
                  </>
                )}
              </p>
            </motion.form>

            <MyNotesPanel
              id={MY_NOTES_PANEL_ID}
              open={myNotesOpen}
              draft={draft}
              error={draftError}
              collection={collection}
              onDraftChange={(value) => {
                setDraft(value);
                if (draftError) setDraftError(null);
              }}
              onApply={applyMyNotes}
              onRestore={restoreSamples}
              onClose={() => {
                setMyNotesOpen(false);
                myNotesToggleRef.current?.focus();
              }}
            />

            <motion.div variants={rise}>
              <AnimatePresence initial={false}>
                {showModelNote && (
                  <motion.div
                    key="model-note"
                    className="model-note-shell"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0, transition: { duration: 0.45, ease: EASE_OUT } }}
                  >
                    <p className="model-note">
                      <span className="model-note-mark" aria-hidden="true">
                        i
                      </span>
                      <span>
                        Your first search downloads a search model of about 23&nbsp;MB, plus runtime files (about
                        14&nbsp;MB). Your browser keeps them for next time. You can browse the sample notes right away.
                      </span>
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            <motion.div className="examples" variants={rise}>
              <p className="examples-label" id="examples-label">
                Or try an example
              </p>
              <motion.ul
                className="example-list"
                aria-labelledby="examples-label"
                variants={{ shown: { transition: { staggerChildren: 0.07, delayChildren: 0.1 } } }}
              >
                {EXAMPLE_QUERIES.map((example) => (
                  <motion.li key={example} variants={rise}>
                    <button type="button" className="example" onClick={(event) => handleExample(example, event)}>
                      {example}
                    </button>
                  </motion.li>
                ))}
              </motion.ul>
            </motion.div>

            <StatusPanel status={status} modelReady={engine.modelReady} doneMessage={doneMessage} notice={notice} />

            <AnimatePresence>
              {status.phase === 'error' && (
                <motion.div
                  key="alert"
                  className="alert"
                  role="alert"
                  initial={{ opacity: 0, y: 12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, transition: { duration: 0.2, ease: EASE_IN } }}
                  transition={{ duration: 0.5, ease: EASE_OUT }}
                >
                  <p className="alert-title">
                    {status.stage === 'load'
                      ? 'The search model didn’t download.'
                      : status.stage === 'worker'
                        ? 'Search couldn’t start in this browser.'
                        : 'Something went wrong while searching.'}
                  </p>
                  <p className="alert-body">
                    {status.stage === 'load'
                      ? 'Check your connection, then try again. Your notes are still here to read.'
                      : 'Try again. Your notes are still here to read.'}
                  </p>
                  <p className="alert-detail">Details: {status.message}</p>
                  <div className="alert-actions">
                    <button type="button" className="button button-primary" onPointerDown={ripple} onClick={retry}>
                      Try again
                    </button>
                    <button type="button" className="text-button" onClick={() => openCollection()}>
                      {browseLabel}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait" initial={false}>
              {results ? (
                <ResultsList
                  key={`results-${collection.version}`}
                  results={results}
                  collection={collection}
                  linked={linked}
                  onLink={setLinked}
                  onShowInCollection={openCollection}
                />
              ) : (
                status.phase !== 'error' && <ResultsPlaceholder key="placeholder" />
              )}
            </AnimatePresence>
          </motion.div>

          <motion.aside
            className="margin-notes"
            aria-label="About this demo"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, ease: EASE_OUT, delay: 1.25 }}
          >
            <div className="map-rail">
              <MeaningMap
                collection={collection}
                status={status}
                results={results}
                linked={linked}
                onLink={setLinked}
              />
            </div>
            <div className="margin-note-group">
              <div className="margin-note">
                <h2 className="margin-title">In the sample</h2>
                <p>
                  Twelve fictional interview excerpts about a team collaboration app: inviting colleagues, finding old
                  decisions, billing, and leaving a workspace.
                </p>
              </div>
              <div className="margin-note">
                <h2 className="margin-title">On your device</h2>
                <p>
                  The model runs in your browser. Queries and notes are never uploaded.{' '}
                  <a href="#how">How search works</a>
                </p>
              </div>
            </div>
          </motion.aside>
        </motion.div>

        <HowItWorks
          onTryIt={tryFromExplainer}
          modelReady={engine.modelReady}
          explain={engine.explain}
          samples={collection.kind === 'sample' ? collection : SAMPLE_FOR_EXPLAINER}
        />
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <p>
            <span className="wordmark-small">Fieldnote</span> — a demo of search that runs in your browser. The sample
            interviews are fictional.
          </p>
          <p>
            Model: <a href={MODEL_CARD_URL}>Xenova/all-MiniLM-L6-v2 model card</a> on Hugging Face, run with
            Transformers.js and ONNX Runtime Web.
          </p>
        </div>
      </footer>

      <AnimatePresence>
        {ghost && (
          <motion.span
            key={ghost.key}
            className="chip-ghost"
            aria-hidden="true"
            style={{ left: ghost.from.left, top: ghost.from.top, width: ghost.from.width, height: ghost.from.height }}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: ghost.dx, y: ghost.dy, opacity: [1, 1, 0], scale: 0.96 }}
            transition={{ duration: 0.6, ease: EASE_OUT, opacity: { duration: 0.6, times: [0, 0.6, 1] } }}
            onAnimationComplete={() => setGhost(null)}
          >
            {ghost.text}
          </motion.span>
        )}
      </AnimatePresence>

      <CollectionDialog collection={collection} view={view} onClose={closeCollection} />
    </>
  );
}
