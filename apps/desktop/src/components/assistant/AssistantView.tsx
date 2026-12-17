import { MessageSquarePlus } from "lucide-react";
import type { AssistantReadiness } from "../../shared/commands/assistant";
import { useApprovals } from "../../shared/useApprovals";
import { useAssistantChat } from "../../shared/useAssistantChat";
import { useLocale } from "../../shared/useLocale";
import { ApprovalCard, FinishedCard } from "./ApprovalCard";
import { noticeText } from "./assistantNotice";
import { ChatComposer } from "./ChatComposer";
import { ChatLog } from "./ChatLog";
import "./AssistantView.css";

/** The assistant tab (AS-C6): approval cards above, the chat below. */
export function AssistantView({ readiness }: { readiness: AssistantReadiness }) {
  const { t } = useLocale();
  if (readiness !== "ready") {
    return <p className="assistant-gate">{t(readiness === "not_configured" ? "assistant.notConfigured" : "assistant.signedOut")}</p>;
  }
  return <AssistantChat />;
}

function AssistantChat() {
  const { t } = useLocale();
  const { state, setDraft, send, stop, startNew } = useAssistantChat();
  const { cards, busy, error, decide, cancel } = useApprovals();
  const running = state.turn !== null;
  return (
    <section className="assistant">
      <div className="assistant-toolbar">
        <button className="icon-button" aria-label={t("assistant.newChat")} title={t("assistant.newChat")} disabled={running} onClick={startNew}>
          <MessageSquarePlus size={15} />
        </button>
      </div>
      {cards.open.length > 0 && (
        <div className="approval-list" role="region" aria-label={t("assistant.cards")}>
          {cards.open.map((card) => (
            <ApprovalCard key={card.id} card={card} busy={busy === card.id} onDecide={(c, d) => void decide(c, d)} onCancel={(c) => void cancel(c)} />
          ))}
        </div>
      )}
      {cards.recent.length > 0 && <ul className="approval-recent">{cards.recent.map((card) => <FinishedCard key={card.id} card={card} />)}</ul>}
      {error && <p className="assistant-notice" role="alert">{t(error === "conflict" ? "assistant.card.stale" : noticeText({ kind: "error", code: error }))}</p>}
      <ChatLog lines={state.lines} turn={state.turn} />
      {state.notice && <p className="assistant-notice" role="status">{t(noticeText(state.notice))}</p>}
      <ChatComposer
        draft={state.draft}
        running={running}
        canStop={Boolean(state.turn?.turnId)}
        onDraft={setDraft}
        onSend={() => void send()}
        onStop={() => void stop()}
      />
    </section>
  );
}
