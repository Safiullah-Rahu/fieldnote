import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, type FocusEvent, type PointerEvent } from 'react';
import type { Collection, Note } from '../data/sampleNotes';
import type { ResultSet } from '../search/useSemanticSearch';
import { EASE_IN, EASE_OUT, SPRING_LAYOUT, SPRING_POP } from '../motion/tokens';

interface Props {
  results: ResultSet;
  collection: Collection;
  /** Collection index of the excerpt highlighted here and on the map. */
  linked: number | null;
  onLink: (index: number | null) => void;
  onShowInCollection: (noteId: string, rank: number) => void;
}

/** Formats a score with a true minus sign, e.g. "0.62" or "−0.04". */
export function formatScore(score: number): string {
  const fixed = Math.abs(score).toFixed(2);
  return score < -0.005 ? `−${fixed}` : fixed;
}

/**
 * The passage, word for word, inked onto the page one word after another. Screen readers
 * get the plain sentence instead of one word at a time. Long passages ink faster, so the
 * whole passage is always readable within about a second.
 */
function InkedQuote({ text, delay }: { text: string; delay: number }) {
  const words = text.split(' ');
  const step = Math.min(0.022, 0.9 / words.length);
  return (
    <>
      <span className="visually-hidden">{text}</span>
      <span aria-hidden="true">
      {words.map((word, i) => (
        <span key={i}>
          <motion.span
            className="ink-word"
            initial={{ opacity: 0, y: '0.4em' }}
            animate={{ opacity: 1, y: '0em' }}
            transition={{ duration: 0.55, ease: EASE_OUT, delay: delay + i * step }}
          >
            {word}
          </motion.span>
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
      </span>
    </>
  );
}

/** Counts up to the score; the exact value is always available to screen readers. */
function ScoreValue({ value, delay }: { value: number; delay: number }) {
  const reduce = useReducedMotion();
  const count = useMotionValue(reduce ? value : 0);
  const text = useTransform(count, formatScore);
  useEffect(() => {
    if (reduce) {
      count.set(value);
      return;
    }
    const controls = animate(count, value, { duration: 1.1, ease: EASE_OUT, delay });
    return () => controls.stop();
  }, [count, value, delay, reduce]);
  return (
    <span className="hit-score-value">
      <span className="visually-hidden">{formatScore(value)}</span>
      <motion.span aria-hidden="true">{text}</motion.span>
    </span>
  );
}

/** A pen circle drawn around the first result's rank. */
function PenCircle({ delay }: { delay: number }) {
  return (
    <svg className="pen-circle" viewBox="0 0 60 60" aria-hidden="true" focusable="false">
      <motion.path
        d="M44 9 C33 2 14 5 8 20 C2 35 11 53 30 54 C48 55 57 40 54 26 C52 16 45 9 35 8"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ pathLength: { duration: 0.8, ease: EASE_OUT, delay }, opacity: { duration: 0.1, delay } }}
      />
    </svg>
  );
}

/** Shown in place of the results before the first search: where the passages will land. */
export function ResultsPlaceholder() {
  return (
    <motion.section
      className="results-placeholder"
      aria-labelledby="placeholder-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, y: -8, filter: 'blur(3px)', transition: { duration: 0.25, ease: EASE_IN } }}
      transition={{ duration: 0.8, ease: EASE_OUT, delay: 1.4 }}
    >
      <p id="placeholder-title" className="placeholder-title">
        Your three closest passages will appear here, word for word.
      </p>
      <ol className="placeholder-rows" aria-hidden="true">
        {[0.92, 0.74, 0.83].map((width, i) => (
          <li key={i} className="placeholder-row" style={{ '--i': i } as React.CSSProperties}>
            <span className="placeholder-rank">{i + 1}</span>
            <span className="placeholder-lines">
              <span className="placeholder-line" style={{ width: `${width * 100}%` }} />
              <span className="placeholder-line" style={{ width: `${(width - 0.3) * 100}%` }} />
            </span>
          </li>
        ))}
      </ol>
    </motion.section>
  );
}

export function ResultsList({ results, collection, linked, onLink, onShowInCollection }: Props) {
  const rows = results.hits
    .map((hit) => ({ hit, note: collection.notes[hit.index] as Note | undefined }))
    .filter((row): row is { hit: ResultSet['hits'][number]; note: Note } => row.note !== undefined);

  const fewer = results.total < 3;

  return (
    <motion.section
      className="results"
      aria-labelledby="results-title"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10, transition: { duration: 0.2, ease: EASE_IN } }}
      transition={{ duration: 0.6, ease: EASE_OUT }}
    >
      <header className="results-head">
        <h2 id="results-title">Closest passages</h2>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={results.id}
            className="results-context"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25, ease: EASE_OUT }}
          >
            for <span className="results-query">“{results.query}”</span> in {collection.label}
            <span className="results-count">
              {' '}
              · {results.total} excerpt{results.total === 1 ? '' : 's'} searched in {results.ms} ms on this device
            </span>
          </motion.p>
        </AnimatePresence>
      </header>
      <motion.span
        key={`rule-${results.id}`}
        className="results-rule"
        aria-hidden="true"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.9, ease: EASE_OUT }}
      />

      <AnimatePresence initial={false}>
        {fewer && (
          <motion.p
            className="results-note"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            {results.total === 1
              ? 'This collection has only one excerpt, so it is the only passage shown.'
              : `This collection has only ${results.total} excerpts, so all of them are shown, closest first.`}
          </motion.p>
        )}
      </AnimatePresence>

      <ol className="hits">
        <AnimatePresence mode="popLayout" initial={true}>
          {rows.map(({ hit, note }, i) => {
            const rank = i + 1;
            const delay = 0.12 + i * 0.12;
            return (
              <motion.li
                layout="position"
                className="hit"
                key={note.id}
                data-rank={rank}
                data-linked={linked === hit.index || undefined}
                onPointerEnter={(event: PointerEvent) => {
                  // On touch screens a tap would leave the highlight stuck; keyboard focus still links.
                  if (event.pointerType !== 'touch') onLink(hit.index);
                }}
                onPointerLeave={(event: PointerEvent) => {
                  if (event.pointerType !== 'touch') onLink(null);
                }}
                onFocus={() => onLink(hit.index)}
                onBlur={(event: FocusEvent<HTMLLIElement>) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onLink(null);
                }}
                initial={{ opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -28, transition: { duration: 0.28, ease: EASE_IN } }}
                transition={{ layout: SPRING_LAYOUT, opacity: { duration: 0.5, delay }, y: { duration: 0.7, ease: EASE_OUT, delay } }}
              >
                <span className="hit-rank" aria-hidden="true">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={rank}
                      className="hit-rank-number"
                      initial={{ y: '-70%', opacity: 0 }}
                      animate={{ y: '0%', opacity: 1 }}
                      exit={{ y: '70%', opacity: 0 }}
                      transition={SPRING_POP}
                    >
                      {rank}
                    </motion.span>
                  </AnimatePresence>
                  {rank === 1 && <PenCircle key={`pen-${results.id}`} delay={delay + 0.45} />}
                </span>
                <figure className="hit-body">
                  <blockquote className="hit-quote">
                    <p>
                      <InkedQuote text={note.text} delay={delay + 0.08} />
                    </p>
                  </blockquote>
                  <figcaption className="hit-meta">
                    <span className="source-id">{note.id}</span>
                    {note.role && <span className="hit-role">{note.role}</span>}
                    <span className="hit-score">
                      cosine similarity <ScoreValue value={hit.score} delay={delay + 0.2} />
                      <span className="score-bar" aria-hidden="true">
                        <motion.span
                          className="score-bar-fill"
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: Math.max(0, Math.min(1, hit.score)) }}
                          transition={{ duration: 1.1, ease: EASE_OUT, delay: delay + 0.2 }}
                        />
                      </span>
                    </span>
                    <button
                      type="button"
                      className="text-button hit-open"
                      onClick={() => onShowInCollection(note.id, rank)}
                    >
                      Show in collection<span className="visually-hidden"> ({note.id})</span>
                    </button>
                  </figcaption>
                </figure>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>

      <p className="score-explainer">
        <strong>Cosine similarity</strong> measures how closely the meaning of a passage lines up with your words, on a
        scale from −1 to 1. Higher is closer. It ranks passages against each other; it is not a percentage match. The
        small bar shows the score from 0 to 1.
      </p>
    </motion.section>
  );
}
