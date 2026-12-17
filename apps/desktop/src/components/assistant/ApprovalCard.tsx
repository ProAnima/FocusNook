import type { Approval, ApprovalState, RiskClass } from "../../shared/commands/assistant";
import type { TranslationKey } from "../../shared/translations/types";
import { useLocale } from "../../shared/useLocale";

const RISK_LABEL: Record<RiskClass, TranslationKey> = {
  read: "assistant.risk.reversible",
  draft: "assistant.risk.reversible",
  reversible: "assistant.risk.reversible",
  outbound: "assistant.risk.outbound",
  destructive: "assistant.risk.destructive",
};

const STATE_LABEL: Record<ApprovalState, TranslationKey> = {
  proposed: "assistant.card.waiting",
  approved: "assistant.card.approved",
  executing: "assistant.card.executing",
  done: "assistant.card.done",
  failed: "assistant.card.failed",
  rejected: "assistant.card.rejected",
  superseded: "assistant.card.superseded",
  expired: "assistant.card.expired",
  cancelled: "assistant.card.cancelled",
};

/** Calls with a cancel window (ADR 0007): only these can be stopped after "approve". */
const WITH_WINDOW: readonly RiskClass[] = ["outbound", "destructive"];

interface ApprovalCardProps {
  card: Approval;
  busy: boolean;
  onDecide: (card: Approval, decision: "approve" | "reject") => void;
  onCancel: (card: Approval) => void;
}

/**
 * One action the assistant wants to take. The text is the assistant's code describing the
 * exact payload (never the model's words), shown as is; the decision carries its hash.
 */
export function ApprovalCard({ card, busy, onDecide, onCancel }: ApprovalCardProps) {
  const { t } = useLocale();
  const canCancel = card.state === "approved" && WITH_WINDOW.includes(card.riskClass);
  return (
    <article className={`approval-card risk-${card.riskClass}`} aria-label={`${t(RISK_LABEL[card.riskClass])}: ${card.tool}`}>
      <header className="approval-card-head">
        <span className="approval-risk">{t(RISK_LABEL[card.riskClass])}</span>
        {card.origin === "inbound" && <span className="approval-origin">{t("assistant.card.inbound")}</span>}
      </header>
      <pre className="approval-preview">{card.preview}</pre>
      <div className="approval-actions">
        {card.state === "proposed" ? (
          <>
            <button className="preset-button is-active" disabled={busy} onClick={() => onDecide(card, "approve")}>
              {t("assistant.card.approve")}
            </button>
            <button className="preset-button" disabled={busy} onClick={() => onDecide(card, "reject")}>
              {t("assistant.card.reject")}
            </button>
          </>
        ) : (
          <span className="approval-state" role="status">{t(STATE_LABEL[card.state])}</span>
        )}
        {canCancel && (
          <button className="preset-button" disabled={busy} onClick={() => onCancel(card)}>
            {t("assistant.card.cancel")}
          </button>
        )}
      </div>
    </article>
  );
}

/** A card that already ended, in one line: what happened to it. */
export function FinishedCard({ card }: { card: Approval }) {
  const { t } = useLocale();
  return (
    <li className={`approval-finished state-${card.state}`}>
      <code className="approval-tool">{card.tool}</code>
      <span>{t(STATE_LABEL[card.state])}</span>
    </li>
  );
}
