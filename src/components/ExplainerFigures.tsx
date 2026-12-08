import { motion, useInView, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Note } from '../data/sampleNotes';
import type { Token } from '../search/protocol';
import { EASE_OUT, SPRING_LAYOUT } from '../motion/tokens';
import { formatScore } from './ResultsList';

/** Word pieces that carry the matched meanings, tinted like the words in the cards above. */
const PAIR_OF_PIECE: Record<string, number> = {
  quitting: 1,
  quit: 1,
  '##ting': 1,
  leave: 1,
  wipe: 2,
  out: 2,
  lose: 2,
  documents: 3,
  files: 3,
};

const SPECIAL = new Set(['[CLS]', '[SEP]']);

function TokenRow({ label, tokens, start }: { label: string; tokens: Token[]; start: number }) {
  return (
    <div className="tok-row">
      <span className="tok-label">{label}</span>
      <ol className="tok-list">
        {tokens.map((token, i) => (
          <motion.li
            key={`${i}-${token.id}`}
            className="tok"
            data-special={SPECIAL.has(token.text) || undefined}
            data-pair={PAIR_OF_PIECE[token.text]}
            variants={{
              hidden: { opacity: 0, y: 8, scale: 0.94 },
              shown: {
                opacity: 1,
                y: 0,
                scale: 1,
                transition: { duration: 0.45, ease: EASE_OUT, delay: start + i * 0.035 },
              },
            }}
          >
            <span className="tok-text">{token.text}</span>
            <span className="tok-id">{token.id}</span>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

interface TokenProps {
  question: string;
  excerptLabel: string;
  tokens: [Token[], Token[]] | null;
  vocabSize: number | null;
}

/** The two sentences as the model's tokenizer splits them: word pieces and their numbers. */
export function TokenStrip({ question, excerptLabel, tokens, vocabSize }: TokenProps) {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const reduce = useReducedMotion();
  const continued = tokens?.some((row) => row.some((token) => token.text.startsWith('##'))) ?? false;
  const ghost = question.split(' ');

  return (
    <figure className="tokens" ref={ref} data-ready={tokens ? true : undefined}>
      {tokens ? (
        <motion.div
          className="tok-rows"
          aria-hidden="true"
          initial={reduce ? false : 'hidden'}
          animate={inView || reduce ? 'shown' : 'hidden'}
        >
          <TokenRow label="Question" tokens={tokens[0]} start={0} />
          <TokenRow label={excerptLabel} tokens={tokens[1]} start={0.25} />
        </motion.div>
      ) : (
        <div className="tok-rows" aria-hidden="true">
          <div className="tok-row">
            <span className="tok-label">Question</span>
            <ol className="tok-list">
              {ghost.map((word, i) => (
                <li key={i} className="tok tok-ghost" style={{ '--i': i } as CSSProperties}>
                  <span className="tok-text">{word}</span>
                  <span className="tok-id">·····</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      <figcaption className="tok-caption">
        {tokens ? (
          <>
            <span className="visually-hidden">
              The question becomes {tokens[0].length} word pieces and the excerpt {tokens[1].length}.{' '}
            </span>
            First the model’s tokenizer splits each sentence into word pieces from its vocabulary of{' '}
            {vocabSize?.toLocaleString('en-US') ?? 'about 30,000'} and swaps each piece for its number. [CLS] and [SEP]
            mark where a sentence starts and ends.
            {continued && ' A piece that starts with ## continues the word before it.'}
          </>
        ) : (
          <>
            First the model’s tokenizer splits each sentence into word pieces and swaps each for a number. After your
            first search, the real pieces and numbers appear here.
          </>
        )}
      </figcaption>
    </figure>
  );
}

interface RankingProps {
  notes: readonly Note[];
  /** The question's cosine similarity with each note, in collection order. */
  scores: number[] | null;
  highlightId: string;
}

/**
 * Every sample excerpt scored against the question. The bars grow in collection order,
 * then the rows slide into ranked order; the top three are the passages that come back.
 */
export function RankingChart({ notes, scores, highlightId }: RankingProps) {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const reduce = useReducedMotion();
  const [sorted, setSorted] = useState(false);

  useEffect(() => {
    if (!scores || !inView) return;
    if (reduce) {
      setSorted(true);
      return;
    }
    const timer = window.setTimeout(() => setSorted(true), 1500);
    return () => window.clearTimeout(timer);
  }, [scores, inView, reduce]);

  const ranked = useMemo(
    () => (scores ? notes.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b) : null),
    [notes, scores],
  );
  const max = scores ? Math.max(...scores, 1e-6) : 1;
  const order = sorted && ranked ? ranked : notes.map((_, i) => i);
  const grow = scores !== null && (inView || reduce === true);

  return (
    <figure className="ranking" ref={ref} data-ready={scores ? true : undefined} data-sorted={sorted || undefined}>
      <ol className="rank-list" aria-hidden={scores ? undefined : true}>
        {order.map((index, place) => {
          const note = notes[index];
          const score = scores?.[index] ?? 0;
          const position = ranked ? ranked.indexOf(index) : -1;
          return (
            <motion.li
              layout="position"
              key={note.id}
              className="rank-row"
              data-top={(sorted && position < 3) || undefined}
              data-place={sorted ? place + 1 : undefined}
              data-highlight={note.id === highlightId || undefined}
              transition={{ layout: SPRING_LAYOUT }}
            >
              <span className="rank-id source-id">{note.id}</span>
              <span className="rank-bar" aria-hidden="true">
                <motion.span
                  className="rank-fill"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: grow ? Math.max(0, score) / max : 0 }}
                  transition={{ duration: 0.9, ease: EASE_OUT, delay: grow ? 0.1 + index * 0.06 : 0 }}
                />
              </span>
              <span className="rank-score">{scores ? formatScore(score) : '—'}</span>
            </motion.li>
          );
        })}
      </ol>
      <figcaption className="rank-caption">
        {scores ? (
          <>
            The question’s cosine similarity with each of the {notes.length} sample excerpts, worked out in your
            browser. Bars run from 0 to the highest score. The three highest come back as the closest passages.
          </>
        ) : (
          <>After your first search, this chart scores all {notes.length} sample excerpts against the question.</>
        )}
      </figcaption>
    </figure>
  );
}
