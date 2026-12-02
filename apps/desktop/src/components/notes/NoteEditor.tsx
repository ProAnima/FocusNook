import { useEffect, useId, useRef } from "react";
import { Check, X } from "lucide-react";
import { useLocale } from "../../shared/useLocale";
import { useNoteEditor } from "./useNoteEditor";

export function NoteEditor({
  initialBody,
  onCancel,
  onSave,
}: {
  initialBody: string;
  onCancel: () => void;
  onSave: (body: string) => Promise<boolean>;
}) {
  const { value, setValue, saving, failed, canSave, save } = useNoteEditor(initialBody, onSave);
  const { t } = useLocale();
  const hintId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (failed && !saving) inputRef.current?.focus();
  }, [failed, saving]);

  return (
    <form className="note-editor" aria-busy={saving} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <textarea
        ref={inputRef}
        aria-label={t("notes.body")}
        aria-describedby={hintId}
        aria-keyshortcuts="Control+Enter Meta+Enter Escape"
        value={value}
        autoFocus
        disabled={saving}
        rows={6}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (!saving) onCancel();
          }
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
            event.preventDefault();
            void save();
          }
        }}
      />
      <div className="note-editor-actions">
        <button className="icon-button" type="submit" disabled={!canSave} title={t("common.save")} aria-label={t("common.save")}>
          <Check size={13} />
        </button>
        <button className="icon-button" type="button" disabled={saving} onClick={onCancel} title={t("common.cancel")} aria-label={t("common.cancel")}>
          <X size={13} />
        </button>
      </div>
      <p id={hintId} className="note-editor-hint">{t("notes.editHint")}</p>
      {failed && <p className="note-error" role="alert">{t("notes.saveError")}</p>}
    </form>
  );
}
