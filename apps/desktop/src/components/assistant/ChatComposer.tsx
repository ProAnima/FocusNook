import type { KeyboardEvent } from "react";
import { ArrowUp, Square } from "lucide-react";
import { useLocale } from "../../shared/useLocale";

interface ChatComposerProps {
  draft: string;
  running: boolean;
  /** Stop is possible once the server named the turn. */
  canStop: boolean;
  onDraft: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
}

/** Enter sends, Shift+Enter breaks the line; while an answer streams, the button stops it. */
export function ChatComposer({ draft, running, canStop, onDraft, onSend, onStop }: ChatComposerProps) {
  const { t } = useLocale();
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!running) onSend();
  };
  return (
    <div className="assistant-composer">
      <textarea
        className="assistant-input"
        value={draft}
        rows={2}
        maxLength={20000}
        aria-label={t("assistant.inputLabel")}
        placeholder={t("assistant.inputPlaceholder")}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {running ? (
        <button className="assistant-send" aria-label={t("assistant.stop")} title={t("assistant.stop")} disabled={!canStop} onClick={onStop}>
          <Square size={14} />
        </button>
      ) : (
        <button className="assistant-send" aria-label={t("assistant.send")} title={t("assistant.send")} disabled={draft.trim() === ""} onClick={onSend}>
          <ArrowUp size={16} />
        </button>
      )}
    </div>
  );
}
