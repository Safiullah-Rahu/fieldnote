import { motion } from 'motion/react';
import { EASE_OUT } from '../motion/tokens';

const PLAIN = ['Find', 'the', 'quote', 'you'];
const REMEMBERED = ['half', 'remember.'];
const START = 0.32;
const STEP = 0.075;

function Word({ children, index, className }: { children: string; index: number; className?: string }) {
  return (
    <span className="word-mask">
      <motion.span
        className={className ? `word ${className}` : 'word'}
        initial={{ y: '112%', rotate: 5 }}
        animate={{ y: '0%', rotate: 0 }}
        transition={{ duration: 1.05, ease: EASE_OUT, delay: START + index * STEP }}
      >
        {children}
      </motion.span>
    </span>
  );
}

/**
 * The headline rises word by word; "half remember." arrives out of focus and sharpens,
 * like a memory surfacing, then the marker sweeps under it. Screen readers get the
 * sentence once, from the hidden copy.
 */
export function Headline() {
  return (
    <h1 className="headline">
      <span className="visually-hidden">Find the quote you half remember.</span>
      <span className="headline-visual" aria-hidden="true">
        {PLAIN.map((word, index) => (
          <span key={word}>
            <Word index={index}>{word}</Word>{' '}
          </span>
        ))}
        <motion.em
          className="headline-em"
          initial={{ filter: 'blur(9px)', opacity: 0.45 }}
          animate={{ filter: 'blur(0px)', opacity: 1 }}
          transition={{ duration: 1.1, ease: EASE_OUT, delay: START + PLAIN.length * STEP + 0.55 }}
        >
          {REMEMBERED.map((word, index) => (
            <span key={word}>
              <Word index={PLAIN.length + index}>{word}</Word>
              {index < REMEMBERED.length - 1 ? ' ' : ''}
            </span>
          ))}
        </motion.em>
      </span>
    </h1>
  );
}
