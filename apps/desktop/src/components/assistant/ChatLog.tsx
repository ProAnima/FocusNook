import { useEffect, useRef } from "react";
import type { ChatLine, ChatTurn } from "../../shared/assistantChat";
import { useLocale } from "../../shared/useLocale";

/** The conversation, newest at the bottom; the running answer streams into the last line. */
export function ChatLog({ lines, turn }: { lines: ChatLine[]; turn: ChatTurn | null }) {
  const { t } = useLocale();
  const end = useRef<HTMLLIElement>(null);
  const answer = turn?.answer ?? "";
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [lines.length, answer, turn?.clientTurnId]);

  if (lines.length === 0 && !turn) return <p className="assistant-empty">{t("assistant.empty")}</p>;
  return (
    <ol className="assistant-log" aria-label={t("assistant.log")}>
      {lines.map((line) => (
        <li key={line.id} className={`assistant-line from-${line.role}`}>
          {line.text}
        </li>
      ))}
      {turn && (
        <>
          <li className="assistant-line from-user">{turn.text}</li>
          <li className="assistant-line from-assistant is-pending" aria-live="polite" aria-busy="true">
            {answer === "" ? <span className="assistant-thinking">{t(turn.working ? "assistant.working" : "assistant.thinking")}</span> : answer}
          </li>
        </>
      )}
      <li ref={end} className="assistant-log-end" aria-hidden="true" />
    </ol>
  );
}
