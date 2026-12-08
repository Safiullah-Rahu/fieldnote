import { motion } from 'motion/react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Collection } from '../data/sampleNotes';
import { MAX_MY_NOTES } from '../data/sampleNotes';
import { EASE_OUT } from '../motion/tokens';

interface Props {
  id: string;
  open: boolean;
  draft: string;
  error: string | null;
  collection: Collection;
  onDraftChange: (value: string) => void;
  onApply: () => void;
  onRestore: () => void;
  onClose: () => void;
}

const LONG_LINE_WORDS = 350;

const PLACEHOLDER = [
  'The export took all weekend and still left our comments behind.',
  'I only found the decision because I remembered who was in the room.',
].join('\n');

export function MyNotesPanel({ id, open, draft, error, collection, onDraftChange, onApply, onRestore, onClose }: Props) {
  const inputId = useId();
  const helpId = useId();
  const errorId = useId();
  // Stay rendered while the closing animation runs; then hide for real.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The model reads at most 512 word pieces of a line, roughly 350 words; the rest is ignored.
  const longLines = useMemo(
    () => draft.split('\n').filter((line) => line.trim().split(/\s+/).length > LONG_LINE_WORDS).length,
    [draft],
  );

  // A new error moves focus to the box it is about, so it is read out with the field.
  useEffect(() => {
    if (error) textareaRef.current?.focus();
  }, [error]);

  return (
    <motion.div
      id={id}
      className="my-notes-shell"
      hidden={!open && !shown}
      initial={false}
      animate={open ? { height: 'auto', opacity: 1 } : { height: 0, opacity: 0 }}
      transition={{ height: { duration: 0.5, ease: EASE_OUT }, opacity: { duration: open ? 0.4 : 0.2, delay: open ? 0.08 : 0 } }}
      onAnimationComplete={() => {
        if (!open) setShown(false);
      }}
    >
      <div className="my-notes">
      <label htmlFor={inputId} className="field-label">
        Your notes, one short excerpt per line
      </label>
      <p id={helpId} className="field-help">
        Paste English quotes. Blank lines are skipped, and each line gets a source ID (N-01, N-02 …) in the order it
        appears. Up to {MAX_MY_NOTES} lines. Notes stay in this tab’s memory and are cleared when you refresh.
      </p>
      <textarea
        ref={textareaRef}
        id={inputId}
        className="notes-input"
        rows={6}
        value={draft}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        autoComplete="off"
        aria-describedby={error ? `${helpId} ${errorId}` : helpId}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onDraftChange(event.target.value)}
      />
      {longLines > 0 && (
        <p className="field-help field-help-warn">
          {longLines === 1 ? 'One line is' : `${longLines} lines are`} longer than about {LONG_LINE_WORDS} words. The
          model reads only the start of a long line, so split long passages into shorter ones.
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
      <div className="my-notes-actions">
        <button type="button" className="button button-secondary" onClick={onApply}>
          Search these notes
        </button>
        {collection.kind === 'mine' && (
          <button type="button" className="text-button" onClick={onRestore}>
            Restore sample notes
          </button>
        )}
        <button type="button" className="text-button" onClick={onClose}>
          Close
        </button>
      </div>
      </div>
    </motion.div>
  );
}
