import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { Collection } from '../data/sampleNotes';

export interface CollectionView {
  open: boolean;
  /** Excerpt to bring into view and mark, when opened from a result. */
  focusId?: string;
  rank?: number;
}

interface Props {
  collection: Collection;
  view: CollectionView;
  onClose: () => void;
}

/**
 * The full collection in a native modal <dialog>: keyboard accessible, closes with Esc,
 * and returns focus to the control that opened it.
 */
export function CollectionDialog({ collection, view, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (view.open && !dialog.open) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!view.open && dialog.open) {
      dialog.close();
    }
  }, [view.open]);

  // Bring the chosen passage into view and move focus to it.
  useEffect(() => {
    if (!view.open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (view.focusId) {
      const item = dialog.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(view.focusId)}"]`);
      if (item) {
        item.scrollIntoView({ block: 'center', behavior: 'instant' });
        item.focus({ preventScroll: true });
      }
    } else {
      dialog.querySelector<HTMLElement>('.sheet-list')?.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [view.open, view.focusId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      onClose();
      const opener = openerRef.current;
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      // The button that opened the sheet went away meanwhile (e.g. new results): go to the search box.
      else document.getElementById('query')?.focus({ preventScroll: true });
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const count = collection.notes.length;
  const isSample = collection.kind === 'sample';

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby="sheet-title"
      aria-describedby="sheet-description"
      onClick={(event) => {
        // A click on the dimmed backdrop lands on the <dialog> element itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="sheet-inner">
        <header className="sheet-head">
          <div>
            <p className="eyebrow">{isSample ? 'The collection' : 'Pasted in this tab'}</p>
            <h2 id="sheet-title">{collection.label}</h2>
            <p id="sheet-description" className="sheet-description">
              {isSample
                ? `${count} fictional excerpts from interviews about a team collaboration app: inviting colleagues, finding old decisions, billing, and leaving a workspace.`
                : `${count} excerpt${count === 1 ? '' : 's'}, one per pasted line. They are kept in memory and cleared when you refresh.`}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={() => dialogRef.current?.close()}>
            <span aria-hidden="true">×</span>
            <span className="visually-hidden">Close the collection</span>
          </button>
        </header>

        {count === 0 ? (
          <p className="sheet-empty">There are no notes in this collection yet.</p>
        ) : (
          <ol className="sheet-list">
            {collection.notes.map((note, index) => {
              const isTarget = view.focusId === note.id;
              return (
                <li
                  key={note.id}
                  style={{ '--i': Math.min(index, 16) } as CSSProperties}
                  className="sheet-item"
                  data-note-id={note.id}
                  data-target={isTarget || undefined}
                  aria-current={isTarget ? 'true' : undefined}
                  tabIndex={-1}
                >
                  <p className="sheet-meta">
                    <span className="source-id">{note.id}</span>
                    {note.role && <span className="sheet-role">{note.role}</span>}
                    {isTarget && view.rank !== undefined && (
                      <span className="sheet-flag">Closest passage {view.rank}</span>
                    )}
                  </p>
                  <p className="sheet-quote">{note.text}</p>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </dialog>
  );
}
