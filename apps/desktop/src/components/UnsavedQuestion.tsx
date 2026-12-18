import { useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { useBrandText } from "../shared/useBrandText";

/**
 * "Close without saving?" (ProAnima Brand `dlg-keep`; the shared `dialog.unsaved.*` strings come from
 * src/brand/l10n): asked when a window with something typed in it is closed by Esc or its cross.
 * "Keep editing" is focused and is what Esc answers; a click beside it does nothing.
 */
export function UnsavedQuestion({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const b = useBrandText();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    keepRef.current?.focus();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  // Esc stops here, so it never reaches the window underneath.
  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onKeep();
  }

  return (
    <dialog
      ref={dialogRef}
      className="plan-details-dialog unsaved-question"
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onKeyDown={handleKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onKeep();
      }}
    >
      <h2 id={`${id}-title`}>{b("dialog.unsaved.title")}</h2>
      <p id={`${id}-body`}>{b("dialog.unsaved.body")}</p>
      <div className="plan-details-actions unsaved-question-actions">
        <button type="button" onClick={onDiscard}>{b("dialog.unsaved.discard")}</button>
        <button ref={keepRef} className="is-primary" type="button" onClick={onKeep}>{b("dialog.unsaved.keep")}</button>
      </div>
    </dialog>
  );
}
