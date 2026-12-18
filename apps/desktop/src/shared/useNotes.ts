import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { commands, type Note, type NoteGroup } from "./commands";
import { useEventSubscription } from "./useEventSubscription";
import { runWithUpdateDraftGuard } from "./useUpdateDraftGuard";

function useNotesData() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [groups, setGroups] = useState<NoteGroup[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(() => {
    Promise.all([commands.notes.list(), commands.notes.listGroups()])
      .then(([nextNotes, nextGroups]) => {
        setNotes(nextNotes);
        setGroups(nextGroups);
      })
      .catch(() => {
        setNotes([]);
        setGroups([]);
      })
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => refresh(), [refresh]);
  useEventSubscription(commands.serverSync.onCompleted, refresh);
  useEventSubscription(commands.mcp.onChanged, refresh);

  return { notes, setNotes, groups, setGroups, loaded };
}

/** Оптимистично применяет `patch`, затем подменяет заметку ответом команды или откатывает. */
function useNoteEditor(notes: Note[], setNotes: Dispatch<SetStateAction<Note[]>>) {
  return useCallback(
    async (id: string, patch: Partial<Note>, run: () => Promise<Note>) => {
      const previous = notes.find((note) => note.id === id);
      if (!previous) return false;
      setNotes((prev) => prev.map((note) => (note.id === id ? { ...note, ...patch } : note)));
      const updated = await runWithUpdateDraftGuard(run).catch(() => null);
      if (updated) {
        setNotes((prev) => prev.map((note) => {
          if (note.id !== id) return note;
          return {
            ...note,
            ...(patch.body !== undefined && note.body === patch.body ? { body: updated.body } : {}),
            ...(patch.groupId !== undefined && note.groupId === patch.groupId ? { groupId: updated.groupId } : {}),
          };
        }));
      } else {
        // Roll back only this patch; other notes and concurrent folder changes survive.
        setNotes((prev) => prev.map((note) => {
          if (note.id !== id) return note;
          const restored = { ...note };
          if (patch.body !== undefined && note.body === patch.body) restored.body = previous.body;
          if (patch.groupId !== undefined && note.groupId === patch.groupId) restored.groupId = previous.groupId;
          return restored;
        }));
      }
      return updated !== null;
    },
    [notes, setNotes],
  );
}

function useNoteDeletion(notes: Note[], setNotes: Dispatch<SetStateAction<Note[]>>) {
  return useCallback(async (id: string) => {
    const index = notes.findIndex((note) => note.id === id);
    const previous = notes[index];
    if (!previous) return false;
    setNotes((prev) => prev.filter((note) => note.id !== id));
    try {
      await runWithUpdateDraftGuard(() => commands.notes.delete(id));
      return true;
    } catch {
      setNotes((prev) => prev.some((note) => note.id === id)
        ? prev
        : [...prev.slice(0, index), previous, ...prev.slice(index)]);
      return false;
    }
  }, [notes, setNotes]);
}

export function useNotes() {
  const { notes, setNotes, groups, setGroups, loaded } = useNotesData();
  const editNote = useNoteEditor(notes, setNotes);
  const deleteNote = useNoteDeletion(notes, setNotes);
  const prepend = useCallback((created: Note | null) => {
    if (created) setNotes((prev) => [created, ...prev]);
    return created;
  }, [setNotes]);
  const addGroup = useCallback(async (name: string) => {
    const created = await runWithUpdateDraftGuard(() => commands.notes.createGroup(name)).catch(() => null);
    if (created) setGroups((prev) => [...prev, created]);
    return created;
  }, [setGroups]);
  const addNote = useCallback(
    async (body: string, groupId: string | null) => prepend(await runWithUpdateDraftGuard(() => commands.notes.create(body, groupId)).catch(() => null)),
    [prepend],
  );
  const addAudioNote = useCallback(
    async (base64: string, groupId: string | null) =>
      prepend(await runWithUpdateDraftGuard(() => commands.notes.createAudio(base64, groupId)).catch(() => null)),
    [prepend],
  );

  return {
    notes,
    groups,
    loaded,
    addGroup,
    addNote,
    addAudioNote,
    deleteNote,
    moveNoteToGroup: (id: string, groupId: string | null) =>
      editNote(id, { groupId }, () => commands.notes.moveToGroup(id, groupId)),
    updateNote: (id: string, body: string) => editNote(id, { body }, () => commands.notes.update(id, body)),
  };
}
