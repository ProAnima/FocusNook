import { NotebookPen } from "lucide-react";
import type { Note, NoteGroup } from "../../shared/commands";
import { useLocale } from "../../shared/useLocale";
import { EmptyState } from "../EmptyState";
import { NoteRow } from "./NoteRow";

export function NoteList({ notes, groups, loaded, isDesktop, onDelete, onMove, onUpdate, onOpenDetails }: {
  notes: Note[];
  groups: NoteGroup[];
  loaded: boolean;
  isDesktop: boolean;
  onDelete: (id: string) => void;
  onMove: (id: string, groupId: string | null) => void;
  onUpdate: (id: string, body: string) => Promise<boolean>;
  onOpenDetails: (note: Note) => void;
}) {
  const { t } = useLocale();
  if (loaded && notes.length === 0) return <EmptyState icon={NotebookPen} text={t("notes.empty")} />;
  return (
    <ul className="note-list">
      {notes.map((note) => (
        <NoteRow key={note.id} groups={groups} isDesktop={isDesktop} note={note}
          onDelete={onDelete} onOpenDetails={onOpenDetails} onMove={onMove} onUpdate={onUpdate} />
      ))}
    </ul>
  );
}
