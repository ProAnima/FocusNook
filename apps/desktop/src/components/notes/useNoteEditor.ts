import { useRef, useState } from "react";
import { runWithUpdateDraftGuard, useUpdateDraftGuard } from "../../shared/useUpdateDraftGuard";

export function useNoteEditor(initialBody: string, onSave: (body: string) => Promise<boolean>) {
  const [original] = useState(initialBody);
  const [value, setValue] = useState(initialBody);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  useUpdateDraftGuard(value !== original || saving);
  const canSave = Boolean(value.trim()) && value.trim() !== original && !saving;

  async function save() {
    if (!canSave || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailed(false);
    try {
      setFailed(!await runWithUpdateDraftGuard(() => onSave(value.trim())));
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return { value, setValue, saving, failed, canSave, save };
}
