import { useEffect, useMemo, useState } from "react";
import { commands, type Note, type NoteFolderSort } from "../shared/commands";
import { useNotes } from "../shared/useNotes";
import { useLocale } from "../shared/useLocale";
import { AudioMessagePlayer } from "./AudioMessagePlayer";
import { ItemDetailsDialog } from "./ItemDetailsDialog";
import { NoteComposer } from "./notes/NoteComposer";
import { NoteFolders } from "./notes/NoteFolders";
import { NoteList } from "./notes/NoteList";
import { useNoteComposer } from "./notes/useNoteComposer";
import type { FolderSelection } from "./notes/folderModel";

function NoteDetails({ note, onClose }: { note: Note; onClose: () => void }) {
  const { t } = useLocale();
  return (
    <ItemDetailsDialog ariaLabel={note.body || t("notes.audio")} onClose={onClose}>
      {note.body && <p>{note.body}</p>}
      {note.audioPath && <AudioMessagePlayer audioId={note.id} loadAudio={commands.notes.getAudio} />}
    </ItemDetailsDialog>
  );
}

export function NotesView({ isDesktop = true }: { isDesktop?: boolean }) {
  const { notes, groups, loaded, addGroup, addNote, addAudioNote, moveNoteToGroup, updateNote, deleteNote } = useNotes();
  const [activeGroupId, setActiveGroupId] = useState<FolderSelection>("__all");
  const [folderSort, setFolderSort] = useState<NoteFolderSort>("recent");
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [detailsNote, setDetailsNote] = useState<Note | null>(null);
  const { t } = useLocale();
  const visibleNotes = useMemo(
    () => (activeGroupId === "__all" ? notes : notes.filter((note) => note.groupId === activeGroupId)),
    [activeGroupId, notes],
  );
  const composerGroupId = activeGroupId === "__all" ? null : activeGroupId;
  const composer = useNoteComposer(addNote, composerGroupId);

  useEffect(() => {
    commands.settings.getNoteFolderSort().then(setFolderSort).catch(() => setFolderSort("recent"));
  }, []);

  async function handleDelete(id: string) {
    setDeleteFailed(false);
    setDeleteFailed(!await deleteNote(id));
  }

  return (
    <div className="tab-view notes-shell">
      <NoteFolders
        activeGroupId={activeGroupId}
        groups={groups}
        isDesktop={isDesktop}
        notes={notes}
        sort={folderSort}
        onSelect={setActiveGroupId}
        onCreate={(name) => void addGroup(name)}
        onMove={(noteId, groupId) => void moveNoteToGroup(noteId, groupId)}
      />

      <NoteList notes={visibleNotes} groups={groups} loaded={loaded} isDesktop={isDesktop}
        onDelete={(id) => void handleDelete(id)} onOpenDetails={setDetailsNote}
        onMove={(id, groupId) => void moveNoteToGroup(id, groupId)} onUpdate={updateNote} />
      {deleteFailed && <p className="note-error" role="alert">{t("notes.deleteError")}</p>}

      <NoteComposer
        draft={composer.draft}
        saving={composer.saving}
        failed={composer.failed}
        onDraftChange={composer.setDraft}
        onSubmit={() => void composer.submit()}
        onAudioRecorded={(base64) => void addAudioNote(base64, composerGroupId)}
      />

      {detailsNote && <NoteDetails note={detailsNote} onClose={() => setDetailsNote(null)} />}
    </div>
  );
}
