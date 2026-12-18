import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLocale } from "../shared/useLocale";
import { useUnsavedClose } from "../shared/useUnsavedClose";
import { UnsavedQuestion } from "./UnsavedQuestion";

// One accessible modal primitive for item windows (ProAnima Brand, area `dialogs`): a native
// <dialog> opened with showModal(), so a click or tap beside it does nothing and nothing behind it
// can be used. Only its own buttons, the cross and Escape close it; with `unsaved` input the cross
// and Escape ask "Close without saving?" first.
export function ItemDetailsDialog({
  ariaLabel,
  children,
  onClose,
  unsaved = false,
}: {
  ariaLabel: string;
  children: ReactNode;
  onClose: () => void;
  /** Whether closing now would throw away something the person typed. */
  unsaved?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { t } = useLocale();
  const { asking, requestClose, keep, discard } = useUnsavedClose(unsaved, onClose);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    closeRef.current?.focus();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (asking) return;
    // Escape is taken on keydown: a webview may refuse to let a page cancel a repeated `cancel`.
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      requestClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [asking, requestClose]);

  return (
    <dialog
      ref={dialogRef}
      className="plan-details-dialog"
      aria-label={ariaLabel}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
    >
      <button
        ref={closeRef}
        className="icon-button plan-details-close"
        type="button"
        onClick={requestClose}
        title={t("header.close")}
        aria-label={t("header.close")}
      >
        <X size={16} />
      </button>
      {children}
      {asking && <UnsavedQuestion onKeep={keep} onDiscard={discard} />}
    </dialog>
  );
}
