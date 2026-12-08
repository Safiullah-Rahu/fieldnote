import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Collection } from '../data/sampleNotes';
import type { EngineStatus, ResultSet } from '../search/useSemanticSearch';
import { EASE_IN_OUT, EASE_OUT, SPRING_GLIDE, SPRING_POP } from '../motion/tokens';
import { formatScore } from './ResultsList';

const W = 340;
const H = 250;
const PAD_X = 30;
const PAD_Y = 24;
/** How sharply the star is drawn towards the best-scoring passages. */
const STAR_TEMPERATURE = 0.08;

type Point = [number, number];

function toView([x, y]: Point): Point {
  return [PAD_X + ((x + 1) / 2) * (W - 2 * PAD_X), PAD_Y + ((1 - y) / 2) * (H - 2 * PAD_Y)];
}

/** Before the model has read the notes: an even ring (small collections) or a sunflower spiral. */
function restingLayout(n: number): Point[] {
  if (n <= 16) {
    return Array.from({ length: n }, (_, i) => {
      const angle = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2;
      return [Math.cos(angle) * 0.8, Math.sin(angle) * 0.8];
    });
  }
  return Array.from({ length: n }, (_, i) => {
    const radius = 0.92 * Math.sqrt((i + 0.5) / n);
    const angle = i * 2.399963;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

interface Props {
  collection: Collection;
  status: EngineStatus;
  /** Results for this collection, if any. */
  results: ResultSet | null;
  /** Collection index of the excerpt highlighted here and in the results list. */
  linked: number | null;
  onLink: (index: number | null) => void;
}

interface TrailMark {
  key: number;
  from: Point;
  to: Point;
}

/**
 * A live picture of what the model sees. Each excerpt is a dot; once the model has read
 * them, the dots move to where their meanings place them (the two main directions of the
 * real embeddings), and each search drops a star among the passages it scored closest.
 * Decorative for assistive technology: the ranking itself is in the results list.
 */
export function MeaningMap({ collection, status, results, linked, onLink }: Props) {
  const notes = collection.notes;
  const n = notes.length;
  const [hovered, setHovered] = useState<number | null>(null);
  const hover = (index: number | null) => {
    setHovered(index);
    onLink(index);
  };
  // Dots wait for the page's opening choreography only on first load.
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setIntro(false), 2600);
    return () => window.clearTimeout(timer);
  }, []);
  const appear = intro ? 1.05 : 0.05;

  const mapped = results !== null && results.map.points.length === n;
  const positions = useMemo<Point[]>(
    () => (mapped ? results.map.points.map((point) => toView(point)) : restingLayout(n).map((point) => toView(point))),
    [mapped, results, n],
  );

  const lit =
    mapped || status.phase === 'searching'
      ? n
      : status.phase === 'reading'
        ? Math.min(n, status.done)
        : 0;

  const intensity = useMemo(() => {
    if (!mapped) return null;
    const { scores } = results;
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const span = max - min || 1;
    return scores.map((score) => (score - min) / span);
  }, [mapped, results]);

  const top = mapped ? results.hits.map((hit) => hit.index) : [];

  const star = useMemo<Point | null>(() => {
    if (!mapped) return null;
    const { scores } = results;
    const best = Math.max(...scores);
    let sx = 0;
    let sy = 0;
    let total = 0;
    scores.forEach((score, i) => {
      const weight = Math.exp((score - best) / STAR_TEMPERATURE);
      sx += positions[i][0] * weight;
      sy += positions[i][1] * weight;
      total += weight;
    });
    return [sx / total, sy / total];
  }, [mapped, results, positions]);

  // As the search changes, the star travels; a fading wake marks where it came from.
  const [trail, setTrail] = useState<TrailMark[]>([]);
  const lastStarRef = useRef<{ at: Point; version: number } | null>(null);
  useEffect(() => {
    if (!star || !results) {
      lastStarRef.current = null;
      return;
    }
    const last = lastStarRef.current;
    lastStarRef.current = { at: star, version: collection.version };
    if (!last || last.version !== collection.version) return;
    if (Math.hypot(star[0] - last.at[0], star[1] - last.at[1]) < 4) return;
    setTrail((marks) => [...marks.slice(-3), { key: results.id, from: last.at, to: star }]);
  }, [star, results, collection.version]);

  const showLabels = n <= 16;
  const lite = n > 48;
  const radius = n <= 16 ? 5 : n <= 60 ? 3.6 : n <= 200 ? 2.6 : 2;
  const working = status.phase === 'downloading' || status.phase === 'reading' || status.phase === 'searching';
  const state = mapped ? 'mapped' : working ? status.phase : 'resting';
  const explained = mapped ? Math.round(results.map.explained * 100) : null;

  const tip = hovered !== null && hovered < n ? { note: notes[hovered], at: positions[hovered] } : null;
  /** The excerpt to emphasise: under the pointer here, or under the pointer in the results. */
  const focus = hovered ?? linked;
  const threadDelay = results?.live ? 0.3 : 0.75;

  return (
    <figure className="meaning-map" data-state={state}>
      <div className="map-head">
        <h2 className="margin-title">Map of meaning</h2>
        <span className="map-legend" aria-hidden="true">
          <span className="map-legend-dot" /> excerpt
          <span className="map-legend-star">✦</span> your search
        </span>
      </div>

      <div className="map-frame">
        <svg
          className="map-svg"
          viewBox={`0 0 ${W} ${H}`}
          aria-hidden="true"
          focusable="false"
          onPointerLeave={() => hover(null)}
        >
          <defs>
            <radialGradient id="map-star-glow">
              <stop offset="0%" stopColor="#1f3a93" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#1f3a93" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="map-vignette" cx="50%" cy="50%" r="60%">
              <stop offset="60%" stopColor="#fbf8f1" stopOpacity="0" />
              <stop offset="100%" stopColor="#ebe3d3" stopOpacity="0.55" />
            </radialGradient>
          </defs>

          {/* Graph paper: faint orbits and axes. */}
          <g className="map-grid">
            {[0.33, 0.66, 1].map((k, i) => (
              <motion.ellipse
                key={k}
                cx={W / 2}
                cy={H / 2}
                rx={((W - 2 * PAD_X) / 2) * k}
                ry={((H - 2 * PAD_Y) / 2) * k}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 1.6, ease: EASE_OUT, delay: 0.9 + i * 0.18 }}
              />
            ))}
            <line x1={PAD_X} x2={W - PAD_X} y1={H / 2} y2={H / 2} />
            <line x1={W / 2} x2={W / 2} y1={PAD_Y} y2={H - PAD_Y} />
          </g>
          <rect className="map-vignette" width={W} height={H} fill="url(#map-vignette)" />

          {/* The model at work: a sweep while it downloads, pulses while it searches. */}
          {status.phase === 'downloading' && (
            <g className="map-sweep" style={{ transformOrigin: `${W / 2}px ${H / 2}px` }}>
              <line x1={W / 2} y1={H / 2} x2={W / 2} y2={PAD_Y - 6} />
            </g>
          )}
          {status.phase === 'searching' && (
            <g className="map-pulse">
              <ellipse cx={star?.[0] ?? W / 2} cy={star?.[1] ?? H / 2} rx="10" ry="10" />
              <ellipse cx={star?.[0] ?? W / 2} cy={star?.[1] ?? H / 2} rx="10" ry="10" />
            </g>
          )}

          {/* The wake of earlier searches. */}
          {trail.map((mark) => (
            <motion.g
              key={mark.key}
              className="map-trail"
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 1.8, ease: EASE_OUT, delay: 0.2 }}
              onAnimationComplete={() => setTrail((marks) => marks.filter((m) => m.key !== mark.key))}
            >
              <motion.line
                x1={mark.from[0]}
                y1={mark.from[1]}
                x2={mark.to[0]}
                y2={mark.to[1]}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.9, ease: EASE_OUT }}
              />
              <circle cx={mark.from[0]} cy={mark.from[1]} r="2.4" />
            </motion.g>
          ))}

          {/* Threads from the search to its closest passages. */}
          <AnimatePresence>
            {mapped &&
              star &&
              top.map((index, rank) => {
                const [x2, y2] = positions[index] ?? [star[0], star[1]];
                return (
                  <motion.line
                    key={`${results.id}-${index}`}
                    className="map-thread"
                    data-rank={rank + 1}
                    data-focus={focus === index || undefined}
                    x1={star[0]}
                    y1={star[1]}
                    x2={x2}
                    y2={y2}
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.25 } }}
                    transition={{ duration: 0.7, ease: EASE_IN_OUT, delay: threadDelay + rank * 0.16 }}
                  />
                );
              })}
          </AnimatePresence>

          {/* The excerpts. */}
          {notes.map((note, i) => {
            const [x, y] = positions[i];
            const isLit = i < lit;
            const rank = top.indexOf(i);
            const strength = intensity ? intensity[i] : isLit ? 0.55 : 0;
            const r = radius * (intensity ? 0.7 + strength * 0.75 : 1) * (rank >= 0 ? 1.15 : 1);
            if (lite) {
              // Large collections: one CSS transition per dot instead of a JavaScript spring.
              return (
                <g
                  key={note.id}
                  className="map-dot map-dot-lite"
                  data-lit={isLit || undefined}
                  data-rank={rank >= 0 ? rank + 1 : undefined}
                  data-focus={focus === i || undefined}
                  style={{ transform: `translate(${x}px, ${y}px)`, transitionDelay: mapped ? `${(i % 40) * 12}ms` : '0ms' }}
                  onPointerEnter={() => hover(i)}
                >
                  <circle
                    className="map-dot-core"
                    r={r}
                    style={{
                      opacity: intensity ? 0.35 + strength * 0.65 : 1,
                      animationDelay: `${appear * 1000 + Math.min(i, 40) * 18}ms`,
                    }}
                  />
                  <circle className="map-dot-hit" r={Math.max(6, radius * 2)} />
                </g>
              );
            }
            return (
              <motion.g
                key={note.id}
                className="map-dot"
                data-lit={isLit || undefined}
                data-rank={rank >= 0 ? rank + 1 : undefined}
                data-focus={focus === i || undefined}
                initial={{ x, y, scale: 0, opacity: 0 }}
                animate={{ x, y, scale: 1, opacity: 1 }}
                transition={{
                  x: { ...SPRING_GLIDE, delay: mapped ? 0.05 + (i % 40) * 0.02 : 0 },
                  y: { ...SPRING_GLIDE, delay: mapped ? 0.05 + (i % 40) * 0.02 : 0 },
                  scale: { ...SPRING_POP, delay: appear + Math.min(i, 40) * 0.035 },
                  opacity: { duration: 0.4, delay: appear + Math.min(i, 40) * 0.035 },
                }}
                onPointerEnter={() => hover(i)}
              >
                {isLit && <circle className="map-dot-ripple" r={radius * 1.2} />}
                <AnimatePresence>
                  {focus === i && (
                    <motion.circle
                      key="halo"
                      className="map-dot-halo"
                      initial={{ r: r, opacity: 0 }}
                      animate={{ r: r + 6, opacity: 1 }}
                      exit={{ r: r + 9, opacity: 0, transition: { duration: 0.25 } }}
                      transition={SPRING_POP}
                    />
                  )}
                </AnimatePresence>
                <motion.circle
                  className="map-dot-core"
                  initial={false}
                  animate={{ r, opacity: intensity ? 0.35 + strength * 0.65 : 1 }}
                  transition={{ duration: 0.8, ease: EASE_OUT, delay: mapped ? 0.4 : 0 }}
                />
                <circle className="map-dot-hit" r={Math.max(9, radius * 2)} />
                {showLabels && (
                  <text className="map-label" x={radius + 4} y={3.5}>
                    {note.id}
                  </text>
                )}
              </motion.g>
            );
          })}

          {/* The search itself. */}
          <AnimatePresence>
            {mapped && star && (
              <motion.g
                key="star"
                className="map-star"
                initial={{ x: W / 2, y: H / 2, scale: 0, rotate: -90 }}
                animate={{ x: star[0], y: star[1], scale: 1, rotate: 0 }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ x: SPRING_GLIDE, y: SPRING_GLIDE, scale: { ...SPRING_POP, delay: 0.35 }, rotate: { duration: 1, ease: EASE_OUT } }}
              >
                <circle r="22" fill="url(#map-star-glow)" />
                <path d="M0 -9 L2.2 -2.2 L9 0 L2.2 2.2 L0 9 L-2.2 2.2 L-9 0 L-2.2 -2.2 Z" />
              </motion.g>
            )}
          </AnimatePresence>
        </svg>

        <AnimatePresence>
          {tip && (
            <motion.div
              key={tip.note.id}
              className="map-tip"
              aria-hidden="true"
              style={{ left: `${(tip.at[0] / W) * 100}%`, top: `${(tip.at[1] / H) * 100}%` }}
              initial={{ opacity: 0, y: 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
            >
              <span className="map-tip-head">
                <span className="source-id">{tip.note.id}</span>
                {mapped && hovered !== null && (
                  <span className="map-tip-score">cosine similarity {formatScore(results.scores[hovered])}</span>
                )}
              </span>
              <span className="map-tip-text">{tip.note.text}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <figcaption className="map-caption">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={mapped ? 'mapped' : 'resting'}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
          >
            {mapped ? (
              <>
                Each dot is an excerpt, placed by the two directions in which the {n} excerpts’ meanings differ most
                (they hold {explained}% of the spread, so the picture is approximate). The star sits among the passages
                your search scored closest; threads lead to the top {top.length}. Rankings use all 384 numbers.
              </>
            ) : (
              <>
                Each dot is one of the {n} excerpts. After your first search, the model places them by meaning and drops
                your question among them.
              </>
            )}
          </motion.span>
        </AnimatePresence>
      </figcaption>
    </figure>
  );
}
