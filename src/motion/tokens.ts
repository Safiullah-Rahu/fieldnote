/** Shared motion language: one family of curves and springs for the whole page. */

/** Long, soft deceleration: things arrive and settle. */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
/** Symmetric ease for things that travel from one place to another. */
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;
/** Quick exit. */
export const EASE_IN = [0.4, 0, 1, 1] as const;

/** Layout moves (results re-ranking, panels resizing). */
export const SPRING_LAYOUT = { type: 'spring', stiffness: 280, damping: 32, mass: 0.9 } as const;
/** Slow glide for points on the meaning map. */
export const SPRING_GLIDE = { type: 'spring', stiffness: 48, damping: 13, mass: 1 } as const;
/** Small, lively elements (badges, the star). */
export const SPRING_POP = { type: 'spring', stiffness: 420, damping: 22 } as const;

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
