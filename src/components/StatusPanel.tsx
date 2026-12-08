import { AnimatePresence, motion } from 'motion/react';
import type { EngineStatus } from '../search/useSemanticSearch';
import { EASE_OUT } from '../motion/tokens';

const STEPS = [
  { phase: 'downloading', label: 'Downloading search model' },
  { phase: 'reading', label: 'Reading your notes' },
  { phase: 'searching', label: 'Searching' },
] as const;

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

interface Props {
  status: EngineStatus;
  modelReady: boolean;
  /** Sentence announced when results arrive. */
  doneMessage: string;
  /** Validation or guidance message that should also be announced. */
  notice: string | null;
}

function phaseText(status: EngineStatus): string {
  switch (status.phase) {
    case 'downloading':
      return status.retry
        ? `The connection dropped. Trying again (attempt ${status.retry.attempt} of ${status.retry.of})…`
        : 'Downloading search model…';
    case 'reading':
      return 'Reading your notes…';
    case 'searching':
      // Searches while typing take a moment and are not announced; their results are.
      return status.quiet ? '' : 'Searching…';
    default:
      return '';
  }
}

/**
 * Shows which of the three stages is running, with real byte progress for the download.
 * Screen readers hear a single polite live region that changes only when the stage
 * changes; the animated copy on screen is hidden from them.
 */
export function StatusPanel({ status, modelReady, doneMessage, notice }: Props) {
  const quiet = status.phase === 'searching' && status.quiet;
  const working =
    !quiet && (status.phase === 'downloading' || status.phase === 'reading' || status.phase === 'searching');
  const currentIndex = STEPS.findIndex((step) => step.phase === status.phase);
  const live = notice ?? (status.phase === 'done' ? doneMessage : phaseText(status));
  const visible = notice ?? phaseText(status);

  let progress: { pct: number | null; text: string } | null = null;
  if (status.phase === 'downloading') {
    const known = status.total > 0;
    progress = {
      pct: known ? Math.min(100, (status.loaded / status.total) * 100) : null,
      text: known
        ? `${megabytes(status.loaded)} of ${status.exact ? '' : 'about '}${megabytes(status.total)}`
        : 'Starting download…',
    };
  } else if (status.phase === 'reading') {
    progress = {
      pct: status.total > 0 ? (status.done / status.total) * 100 : null,
      text: `${status.done} of ${status.total} excerpt${status.total === 1 ? '' : 's'}`,
    };
  }

  return (
    <div
      className="engine"
      data-phase={status.phase}
      data-working={working || undefined}
      data-retrying={(status.phase === 'downloading' && status.retry !== undefined) || undefined}
    >
      <p className="engine-live visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {live}
      </p>

      <AnimatePresence initial={false}>
        {(working || notice) && (
          <motion.div
            key="engine-panel"
            className="engine-panel"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: { duration: 0.35, ease: EASE_OUT, delay: 0.1 } }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
          >
            <div className="engine-panel-inner">
              {working && (
                <ol className="engine-steps" aria-hidden="true">
                  {STEPS.map((step, index) => {
                    let state: 'done' | 'current' | 'todo' = 'todo';
                    if (index < currentIndex || (index === 0 && modelReady && currentIndex !== 0)) state = 'done';
                    if (index === currentIndex) state = 'current';
                    return (
                      <li key={step.phase} data-state={state}>
                        <span className="engine-dot">
                          {state === 'done' && (
                            <svg viewBox="0 0 12 12" focusable="false">
                              <motion.path
                                d="M2.6 6.4 L5 8.6 L9.4 3.6"
                                initial={{ pathLength: 0 }}
                                animate={{ pathLength: 1 }}
                                transition={{ duration: 0.35, ease: EASE_OUT }}
                              />
                            </svg>
                          )}
                        </span>
                        <span className="engine-step-label">{step.label}</span>
                      </li>
                    );
                  })}
                </ol>
              )}

              <AnimatePresence mode="wait" initial={false}>
                <motion.p
                  key={visible}
                  className="engine-line"
                  aria-hidden="true"
                  initial={{ opacity: 0, y: 5, filter: 'blur(2px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -5, filter: 'blur(2px)' }}
                  transition={{ duration: 0.22, ease: EASE_OUT }}
                >
                  {visible}
                </motion.p>
              </AnimatePresence>

              {working && progress && (
                <div className="engine-progress">
                  <div
                    className="meter"
                    role="progressbar"
                    aria-label={status.phase === 'downloading' ? 'Download progress' : 'Notes read'}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress.pct === null ? undefined : Math.round(progress.pct)}
                    aria-valuetext={progress.text}
                    data-indeterminate={progress.pct === null || undefined}
                  >
                    <span
                      className="meter-fill"
                      style={progress.pct === null ? undefined : { transform: `scaleX(${progress.pct / 100})` }}
                    />
                  </div>
                  <span className="engine-count">{progress.text}</span>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
