import { commands, type Note } from "../../shared/commands";
import { AudioMessagePlayer } from "../AudioMessagePlayer";
import { NoteEditor } from "./NoteEditor";

export function NoteContent({ note, editing, expanded, contentId, onExpand, onCancel, onSave, onOpenDetails }: {
  note: Note;
  editing: boolean;
  expanded: boolean;
  contentId: string;
  onExpand: () => void;
  onCancel: () => void;
  onSave: (body: string) => Promise<boolean>;
  onOpenDetails: (note: Note) => void;
}) {
  if (note.kind === "audio") {
    return <AudioMessagePlayer audioId={note.id} loadAudio={commands.notes.getAudio} onOpenDetails={() => onOpenDetails(note)} />;
  }
  return (
    <div id={contentId}>
      {note.title && <strong className="note-title">{note.title}</strong>}
      {editing ? <NoteEditor initialBody={note.body} onCancel={onCancel} onSave={onSave} /> : expanded ? (
        <p className="note-full-body" tabIndex={0}>{note.body}</p>
      ) : (
        <button className="note-body" type="button" aria-expanded={false} aria-controls={contentId} onClick={onExpand}>
          {note.body}
        </button>
      )}
    </div>
  );
}
