import { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../motion/tokens';

/**
 * Types `text` into a controlled value once, after `delay` ms, the way a person would.
 * Any key press, pointer press or focus anywhere on the page completes it at once, so it
 * never competes with the reader. With reduced motion the text is simply there.
 */
export function useTypewriter(text: string, delay = 1300) {
  const [skip] = useState(prefersReducedMotion);
  const [value, setValue] = useState(skip ? text : '');
  const [typing, setTyping] = useState(!skip);
  const doneRef = useRef(skip);
  /** Stops the timer and listeners; set while the animation runs. */
  const finishRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (doneRef.current) return;
    let index = 0;
    let timer = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      window.clearTimeout(timer);
      setValue(text);
      setTyping(false);
      removeListeners();
    };

    const tick = () => {
      index += 1;
      setValue(text.slice(0, index));
      if (index >= text.length) {
        finish();
        return;
      }
      const previous = text[index - 1];
      // A small, uneven rhythm: quicker inside words, a beat after spaces and commas.
      const pause = previous === ' ' ? 70 : /[,.?']/.test(previous) ? 110 : 26 + ((index * 37) % 23);
      timer = window.setTimeout(tick, pause);
    };

    const events = ['pointerdown', 'keydown', 'focusin', 'wheel', 'touchstart'] as const;
    const removeListeners = () => events.forEach((type) => window.removeEventListener(type, finish, true));
    events.forEach((type) => window.addEventListener(type, finish, { capture: true, passive: true }));
    timer = window.setTimeout(tick, delay);
    finishRef.current = finish;

    return () => {
      window.clearTimeout(timer);
      removeListeners();
    };
  }, [text, delay]);

  /** Completes the animation immediately (e.g. before a programmatic search). */
  const complete = useCallback(() => {
    if (doneRef.current) return;
    finishRef.current();
    // The effect may not have started yet (before the first paint).
    doneRef.current = true;
    setValue(text);
    setTyping(false);
  }, [text]);

  return { value, setValue, typing, complete };
}
