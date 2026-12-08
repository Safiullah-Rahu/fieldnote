import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, useId, useMemo } from 'react';
import type { Explanation } from '../search/protocol';
import { EASE_IN_OUT } from '../motion/tokens';
import { formatScore } from './ResultsList';

const ROW_H = 44;
const MID = ROW_H / 2;
const SWEEP_SECONDS = 2.4;

/** Two SVG paths of 1-unit-wide bars: values above the line and values below it. */
function barPaths(values: number[], scale: number): [string, string] {
  let up = '';
  let down = '';
  values.forEach((value, i) => {
    const h = Math.max(0.6, (Math.abs(value) / scale) * (MID - 2));
    if (value >= 0) up += `M${i + 0.15} ${MID}v${-h}h0.7v${h}z`;
    else down += `M${i + 0.15} ${MID}v${h}h0.7v${-h}z`;
  });
  return [up, down];
}

function Row({
  label,
  values,
  scale,
  tone,
  delay,
}: {
  label: string;
  values: number[];
  scale: number;
  tone: 'question' | 'excerpt' | 'product';
  delay: number;
}) {
  const clipId = useId();
  const [up, down] = useMemo(() => barPaths(values, scale), [values, scale]);
  const n = values.length;
  return (
    <div className="fp-row" data-tone={tone}>
      <span className="fp-label">{label}</span>
      <svg className="fp-bars" viewBox={`0 0 ${n} ${ROW_H}`} preserveAspectRatio="none" focusable="false">
        <clipPath id={clipId}>
          <motion.rect
            x="0"
            y="0"
            height={ROW_H}
            initial={{ width: 0 }}
            animate={{ width: n }}
            transition={{ duration: SWEEP_SECONDS, ease: EASE_IN_OUT, delay }}
          />
        </clipPath>
        <line className="fp-axis" x1="0" x2={n} y1={MID} y2={MID} />
        <g clipPath={`url(#${clipId})`}>
          <path className="fp-up" d={up} />
          <path className="fp-down" d={down} />
        </g>
        <motion.line
          className="fp-scan"
          y1="0"
          y2={ROW_H}
          initial={{ x1: 0, x2: 0, opacity: 0 }}
          animate={{ x1: n, x2: n, opacity: [0, 1, 1, 0] }}
          transition={{ duration: SWEEP_SECONDS, ease: EASE_IN_OUT, delay, opacity: { duration: SWEEP_SECONDS, delay, times: [0, 0.05, 0.9, 1] } }}
        />
      </svg>
    </div>
  );
}

function RestingRow({ label, tone }: { label: string; tone: string }) {
  return (
    <div className="fp-row" data-tone={tone} data-resting>
      <span className="fp-label">{label}</span>
      <svg className="fp-bars" viewBox={`0 0 384 ${ROW_H}`} preserveAspectRatio="none" focusable="false">
        <line className="fp-axis" x1="0" x2="384" y1={MID} y2={MID} />
      </svg>
    </div>
  );
}

interface Props {
  pair: Pick<Explanation, 'vectors' | 'cosine'> | null;
  excerptId: string;
}

/**
 * The two sentences' real embeddings, drawn as 384 bars each, then their product number by
 * number. The running total under the scan line is the dot product being added up; it ends
 * at the cosine similarity. Shows an empty baseline until the model has been loaded.
 */
export function Fingerprint({ pair, excerptId }: Props) {
  const reduce = useReducedMotion();
  const product = useMemo(() => (pair ? pair.vectors[0].map((v, i) => v * pair.vectors[1][i]) : null), [pair]);
  const running = useMemo(() => {
    if (!product) return null;
    const sums = new Float64Array(product.length + 1);
    product.forEach((value, i) => (sums[i + 1] = sums[i] + value));
    return sums;
  }, [product]);

  const scale = useMemo(() => {
    if (!pair) return 1;
    let max = 0;
    for (const vector of pair.vectors) for (const v of vector) max = Math.max(max, Math.abs(v));
    return max || 1;
  }, [pair]);
  const productScale = useMemo(() => (product ? Math.max(...product.map(Math.abs)) || 1 : 1), [product]);

  const progress = useMotionValue(0);
  const total = useTransform(progress, (k) => {
    if (!running) return '0.00';
    const index = Math.max(0, Math.min(running.length - 1, Math.round(k)));
    return formatScore(running[index]);
  });

  const productDelay = 0.9;
  useEffect(() => {
    if (!running) return;
    const end = running.length - 1;
    if (reduce) {
      progress.set(end);
      return;
    }
    const controls = animate(progress, end, { duration: SWEEP_SECONDS, ease: EASE_IN_OUT, delay: productDelay });
    return () => controls.stop();
  }, [running, progress, reduce]);

  return (
    <figure className="fingerprint" data-ready={pair ? true : undefined}>
      <div className="fp-rows" aria-hidden="true">
        {pair && product ? (
          <>
            <Row label="Question" values={pair.vectors[0]} scale={scale} tone="question" delay={0} />
            <Row label={`Excerpt ${excerptId}`} values={pair.vectors[1]} scale={scale} tone="excerpt" delay={0.3} />
            <Row label="Multiplied" values={product} scale={productScale} tone="product" delay={productDelay} />
            <div className="fp-total">
              <span className="fp-total-label">Running total</span>
              <motion.span className="fp-total-value">{total}</motion.span>
            </div>
          </>
        ) : (
          <>
            <RestingRow label="Question" tone="question" />
            <RestingRow label={`Excerpt ${excerptId}`} tone="excerpt" />
            <RestingRow label="Multiplied" tone="product" />
          </>
        )}
      </div>
      <figcaption className="fp-caption">
        {pair ? (
          <>
            The real 384 numbers for each sentence, worked out in your browser. Multiply them place by place and add up
            the results, and the total is their cosine similarity: <strong>{formatScore(pair.cosine)}</strong>. Blue
            bars are above zero, grey bars below.
          </>
        ) : (
          <>
            Each sentence becomes 384 numbers. Run any search to load the model, and this panel draws the real numbers
            for these two sentences, worked out on your device.
          </>
        )}
      </figcaption>
    </figure>
  );
}
