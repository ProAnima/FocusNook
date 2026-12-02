import { useRef, useState } from "react";
import type { Note } from "../../shared/commands";
import { runWithUpdateDraftGuard, useUpdateDraftGuard } from "../../shared/useUpdateDraftGuard";

export function useNoteComposer(addNote: (body: string, groupId: string | null) => Promise<Note | null>, groupId: string | null) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  useUpdateDraftGuard(draft.length > 0 || saving);

  async function submit() {
    const body = draft.trim();
    if (!body || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailed(false);
    try {
      const created = await runWithUpdateDraftGuard(() => addNote(body, groupId));
      if (created) setDraft("");
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return { draft, setDraft, saving, failed, submit };
}
