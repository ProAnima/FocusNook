import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { ChevronDown, ChevronUp, GripVertical, Pencil, Trash2 } from "lucide-react";
import { type Note, type NoteGroup } from "../../shared/commands";
import { useHoldToConfirm } from "../../shared/useHoldToConfirm";
import { useLocale } from "../../shared/useLocale";
import { FolderMoveMenu } from "../FolderMoveMenu";
import { NoteContent } from "./NoteContent";
import { NOTE_DRAG_TYPE } from "./folderModel";

interface NoteRowProps {
  groups: NoteGroup[];
  isDesktop: boolean;
  note: Note;
  onDelete: (id: string) => void;
  onOpenDetails: (note: Note) => void;
  onMove: (id: string, groupId: string | null) => void;
  onUpdate: (id: string, body: string) => Promise<boolean>;
}

export function NoteRow({ groups, isDesktop, note, onDelete, onOpenDetails, onMove, onUpdate }: NoteRowProps) {
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const contentId = useId();
  const { t } = useLocale();
  const draggable = isDesktop && !editing;
  const deleteHold = useHoldToConfirm(() => {
    const row = rowRef.current;
    const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
    const target = neighbour?.querySelector<HTMLElement>("button:not(:disabled)")
      ?? row?.closest(".notes-shell")?.querySelector<HTMLElement>(".note-composer textarea");
    target?.focus();
    onDelete(note.id);
  });
  useEffect(() => {
    if (!editing && restoreFocus.current) {
      toggleRef.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing]);
  function startDrag(event: DragEvent<HTMLElement>) {
    if (!draggable) return;
    event.dataTransfer.setData(NOTE_DRAG_TYPE, note.id);
    event.dataTransfer.setData("text/plain", note.id);
    event.dataTransfer.effectAllowed = "move";
  }
  function finishEdit() {
    restoreFocus.current = true;
    setEditing(false);
  }
  async function save(body: string) {
    const saved = await onUpdate(note.id, body);
    if (saved) finishEdit();
    return saved;
  }

  return (
    <li ref={rowRef} className={`note-item ${note.kind === "audio" ? "is-audio" : ""} ${expanded ? "is-expanded" : ""} ${editing ? "is-editing" : ""} ${deleteHold.holding ? "is-delete-holding" : ""}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded && !editing) {
          event.stopPropagation();
          setExpanded(false);
          toggleRef.current?.focus();
        }
      }}>
      <div className="note-toolbar">
        {isDesktop && (
          <button className="note-drag-handle" type="button" draggable={draggable} disabled={!draggable}
            onDragStart={startDrag} title={t("notes.dragHint")} aria-label={t("notes.dragHint")}>
            <GripVertical size={13} />
          </button>
        )}
        {note.kind !== "audio" && (
          <button ref={toggleRef} className="icon-button note-toggle" type="button" disabled={editing}
            aria-expanded={expanded} aria-controls={contentId}
            title={t(expanded ? "notes.collapse" : "notes.expand")} aria-label={t(expanded ? "notes.collapse" : "notes.expand")}
            onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
        <div className="note-item-actions">
          {!editing && <FolderMoveMenu groups={groups} note={note} onMove={onMove} />}
          {note.kind !== "audio" && !editing && (
            <button className="icon-button" type="button" onClick={() => { setExpanded(true); setEditing(true); }}
              title={t("common.edit")} aria-label={t("common.edit")}><Pencil size={13} /></button>
          )}
          {!editing && <button className="icon-button hold-delete-button" type="button"
            title={t("notes.deleteHint")} aria-label={t("common.delete")} {...deleteHold.buttonProps}><Trash2 size={13} /></button>}
        </div>
      </div>
      <div className="note-content">
        <NoteContent note={note} editing={editing} expanded={expanded} contentId={contentId}
          onExpand={() => { setExpanded(true); toggleRef.current?.focus(); }} onCancel={finishEdit}
          onOpenDetails={onOpenDetails} onSave={save} />
      </div>
    </li>
  );
}
