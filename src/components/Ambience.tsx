import { motion, useScroll, useSpring } from 'motion/react';
import { useEffect, type RefObject } from 'react';

/**
 * The room the notebook sits in: slow drifting light on the paper, a fine grain, and a
 * reading lamp that follows a mouse pointer across the spread. Purely decorative.
 */
export function Ambience() {
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 30, restDelta: 0.001 });

  return (
    <>
      <div className="ambience" aria-hidden="true">
        <span className="glow glow-blue" />
        <span className="glow glow-marker" />
        <span className="glow glow-warm" />
        <span className="grain" />
      </div>
      <motion.div className="scroll-progress" aria-hidden="true" style={{ scaleX: progress }} />
    </>
  );
}

/** Moves a soft highlight with the pointer over `target` (fine pointers only). */
export function useReadingLamp(target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = target.current;
    if (!element) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let frame = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      frame = 0;
      element.style.setProperty('--lamp-x', `${x}px`);
      element.style.setProperty('--lamp-y', `${y}px`);
    };
    const move = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      x = event.clientX - rect.left;
      y = event.clientY - rect.top;
      element.dataset.lamp = 'on';
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const leave = () => {
      delete element.dataset.lamp;
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
    };
  }, [target]);
}
