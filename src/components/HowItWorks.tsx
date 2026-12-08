import { motion, useInView, useReducedMotion } from 'motion/react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { EXPLAINER_NOTE_ID, INITIAL_QUERY, SAMPLE_NOTES, type Collection } from '../data/sampleNotes';
import { MODEL_CARD_URL, type Explanation } from '../search/protocol';
import { EASE_OUT } from '../motion/tokens';
import { Fingerprint } from './Fingerprint';
import { RankingChart, TokenStrip } from './ExplainerFigures';

const QUESTION = INITIAL_QUERY;
const EXCERPT = SAMPLE_NOTES.find((note) => note.id === EXPLAINER_NOTE_ID)!;

/** Words in the question and the excerpt that mean the same thing, in reading order. */
const PAIRS: [string, string][] = [
  ['quitting', 'leave'],
  ['wipe out', 'lose'],
  ['documents', 'files'],
];

type Segment = string | { pair: number; text: string };

/** Splits `text` around the given phrases, keeping every character of the original. */
function segment(text: string, phrases: string[]): Segment[] {
  const out: Segment[] = [];
  let rest = text;
  phrases.forEach((phrase, pair) => {
    const at = rest.indexOf(phrase);
    if (at < 0) return;
    if (at > 0) out.push(rest.slice(0, at));
    out.push({ pair, text: phrase });
    rest = rest.slice(at + phrase.length);
  });
  if (rest) out.push(rest);
  return out;
}

const QUESTION_SEGMENTS = segment(
  QUESTION,
  PAIRS.map(([q]) => q),
);
const EXCERPT_SEGMENTS = segment(
  EXCERPT.text,
  PAIRS.map(([, e]) => e),
);

function Linked({
  segments,
  lit,
  active,
  onActive,
}: {
  segments: Segment[];
  lit: number;
  active: number | null;
  onActive: (pair: number | null) => void;
}) {
  return (
    <>
      {segments.map((part, i) =>
        typeof part === 'string' ? (
          <Fragment key={i}>{part}</Fragment>
        ) : (
          <span
            key={i}
            className="pair-word"
            data-pair={part.pair + 1}
            data-lit={part.pair < lit || undefined}
            data-active={active === part.pair || undefined}
            onPointerEnter={() => onActive(part.pair)}
            onPointerLeave={() => onActive(null)}
          >
            {part.text}
            <sup className="pair-num" aria-hidden="true">
              {part.pair + 1}
            </sup>
          </span>
        ),
      )}
    </>
  );
}

const reveal = {
  hidden: { opacity: 0, y: 22 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.8, ease: EASE_OUT } },
};

interface Props {
  onTryIt: (query: string) => void;
  modelReady: boolean;
  explain: (question: string, excerpt: string, samples: Collection) => Promise<Explanation>;
  /** The sample interviews, ranked against the question in step 3. */
  samples: Collection;
}

export function HowItWorks({ onTryIt, modelReady, explain, samples }: Props) {
  const reduce = useReducedMotion() ?? false;
  const pairRef = useRef<HTMLDivElement>(null);
  const pairInView = useInView(pairRef, { once: true, amount: 0.6 });
  const [lit, setLit] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [explanation, setExplanation] = useState<Explanation | null>(null);

  // Light the matching words one pair at a time when the cards come into view.
  useEffect(() => {
    if (reduce) {
      setLit(PAIRS.length);
      return;
    }
    if (!pairInView) return;
    const timers = PAIRS.map((_, i) => window.setTimeout(() => setLit(i + 1), 500 + i * 520));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [pairInView, reduce]);

  // Once the model is on the device, work out the real numbers for the example.
  useEffect(() => {
    if (!modelReady || explanation) return;
    let cancelled = false;
    explain(QUESTION, EXCERPT.text, samples).then((result) => {
      if (!cancelled) setExplanation(result);
    });
    return () => {
      cancelled = true;
    };
  }, [modelReady, explanation, explain, samples]);

  // With reduced motion, everything is simply in place: nothing waits to scroll into view.
  const hidden = reduce ? false : 'hidden';
  const from = <T,>(value: T) => (reduce ? false : value);

  return (
    <section id="how" className="how" aria-labelledby="how-title">
      <motion.div
        className="how-intro"
        initial={hidden}
        whileInView="shown"
        viewport={{ once: true, amount: 0.4 }}
        variants={{ shown: { transition: { staggerChildren: 0.12 } } }}
      >
        <motion.p className="eyebrow" variants={reveal}>
          Under the hood
        </motion.p>
        <motion.h2 id="how-title" variants={reveal}>
          How search works
        </motion.h2>
        <motion.p className="how-lede" variants={reveal}>
          Fieldnote matches meaning, not spelling. Here is the sample question from the search box and the excerpt it
          finds in the sample interviews.
        </motion.p>
      </motion.div>

      <div className="how-body">
        <div className="pair" ref={pairRef}>
          <motion.figure
            className="pair-card"
            initial={from({ opacity: 0, x: -24 })}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{ duration: 0.8, ease: EASE_OUT }}
          >
            <figcaption className="pair-label">Question</figcaption>
            <p className="pair-text">
              <Linked segments={QUESTION_SEGMENTS} lit={lit} active={active} onActive={setActive} />
            </p>
          </motion.figure>
          <motion.p
            className="pair-link"
            initial={from({ opacity: 0, scale: 0.85 })}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{ duration: 0.6, ease: EASE_OUT, delay: 0.25 }}
          >
            <span>no words in common</span>
          </motion.p>
          <motion.figure
            className="pair-card pair-card-quote"
            initial={from({ opacity: 0, x: 24 })}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.12 }}
          >
            <figcaption className="pair-label">
              Excerpt <span className="source-id">{EXCERPT.id}</span>
            </figcaption>
            <blockquote className="pair-text">
              <p>
                <Linked segments={EXCERPT_SEGMENTS} lit={lit} active={active} onActive={setActive} />
              </p>
            </blockquote>
          </motion.figure>
        </div>

        <motion.ol
          className="how-steps"
          initial={hidden}
          whileInView="shown"
          viewport={{ once: true, amount: 0.2 }}
          variants={{ shown: { transition: { staggerChildren: 0.14 } } }}
        >
          <motion.li variants={reveal}>
            <h3>A keyword search would miss it.</h3>
            <p>
              The question says “quitting,” “wipe out” and “documents.” The quote says “leave,” “lose” and “files.” They
              have no words in common, so matching words alone would never connect them.
            </p>
          </motion.li>
          <motion.li variants={reveal}>
            <h3>The model reads both for meaning.</h3>
            <p>
              A small language model,{' '}
              <a href={MODEL_CARD_URL} target="_blank" rel="noreferrer">
                all-MiniLM-L6-v2
              </a>
              , turns each sentence into a list of 384 numbers that describe what it is about. It learned from more than
              a billion pairs of related sentences, so “quitting” lands near “leave,” and “wipe out everyone’s documents”
              lands near “lose their files.”
            </p>
            <TokenStrip
              question={QUESTION}
              excerptLabel={`Excerpt ${EXCERPT.id}`}
              tokens={explanation?.tokens ?? null}
              vocabSize={explanation?.vocabSize ?? null}
            />
            <Fingerprint pair={explanation} excerptId={EXCERPT.id} />
          </motion.li>
          <motion.li variants={reveal}>
            <h3>Closeness becomes a ranking.</h3>
            <p>
              Fieldnote compares the question’s numbers with each excerpt’s numbers. That comparison is the cosine
              similarity, and the three highest come back as the closest passages, word for word.
            </p>
            <RankingChart notes={samples.notes} scores={explanation?.scores ?? null} highlightId={EXCERPT.id} />
          </motion.li>
        </motion.ol>

        <motion.p
          className="privacy"
          initial={from({ opacity: 0, y: 16 })}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.6 }}
          transition={{ duration: 0.7, ease: EASE_OUT }}
        >
          <strong>Privacy.</strong> Your browser downloads the model files once and keeps them in its cache. Your
          questions and interview notes are processed on this device and are never sent to a server.
        </motion.p>

        <button type="button" className="button button-secondary" onClick={() => onTryIt(QUESTION)}>
          Search with this question
        </button>
      </div>
    </section>
  );
}
