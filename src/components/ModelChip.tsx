import { AnimatePresence, motion } from 'motion/react';
import type { ModelState } from '../search/useSemanticSearch';
import { EASE_OUT } from '../motion/tokens';

function label(model: ModelState): { long: string; short: string } {
  switch (model.state) {
    case 'cold':
      return { long: 'Model not loaded yet', short: 'Not loaded' };
    case 'downloading': {
      const percent = model.fraction === null ? null : Math.floor(model.fraction * 100);
      return {
        long: percent === null ? 'Downloading the model' : `Downloading the model · ${percent}%`,
        short: percent === null ? 'Loading' : `${percent}%`,
      };
    }
    case 'ready':
      return { long: 'Model ready on this device', short: 'Ready' };
    case 'failed':
      return { long: 'Model didn’t load', short: 'Not loaded' };
  }
}

/**
 * A small note in the masthead that says where the model stands, whatever the latest
 * search is doing. It is plain text, not a live region: the status panel announces changes.
 */
export function ModelChip({ model }: { model: ModelState }) {
  const text = label(model);
  const fraction = model.state === 'downloading' ? (model.fraction ?? 0) : model.state === 'ready' ? 1 : 0;
  return (
    <p className="model-chip" data-state={model.state}>
      <svg className="model-chip-mark" viewBox="0 0 16 16" aria-hidden="true">
        <circle className="model-chip-track" cx="8" cy="8" r="6" />
        <motion.circle
          className="model-chip-ring"
          cx="8"
          cy="8"
          r="6"
          initial={false}
          animate={{ pathLength: fraction }}
          transition={{ duration: 0.4, ease: EASE_OUT }}
        />
        <circle className="model-chip-core" cx="8" cy="8" r="3" />
      </svg>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={model.state}
          className="model-chip-text"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.35, ease: EASE_OUT }}
        >
          <span className="model-chip-long">{text.long}</span>
          <span className="model-chip-short">{text.short}</span>
        </motion.span>
      </AnimatePresence>
    </p>
  );
}
