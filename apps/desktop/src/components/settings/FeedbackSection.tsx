import { useId, type FormEvent } from "react";
import { FEEDBACK_MAX_CHARS, useFeedback } from "../../shared/useFeedback";
import { useBrandText } from "../../shared/useBrandText";
import type { FeedbackError } from "../../shared/commands/feedback";
import type { FeedbackTranslate, FeedbackTranslationKey } from "./FeedbackSection.strings";

const ERROR_KEYS: Record<FeedbackError, FeedbackTranslationKey> = {
  invalid_message: "feedback.invalidMessage",
  invalid_email: "feedback.invalidEmail",
  rate_limited: "feedback.rateLimited",
  unavailable: "feedback.unavailable",
  failed: "feedback.failed",
};

// Parent supplies the existing locale translator after merging the handoff JSON.
export function FeedbackSection({ t }: { t: FeedbackTranslate }) {
  const id = useId();
  const feedback = useFeedback();
  const b = useBrandText();
  const sending = feedback.status === "sending";
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void feedback.submit();
  }
  const field = (error: FeedbackError, extra = "") =>
    `pa-input pa-input--text${extra}${feedback.error === error ? " pa-input--err" : ""}`;
  return (
    <section className="pa-section feedback-section" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="pa-section-title">{t("feedback.title")}</h3>
      <form className="pa-group pa-form feedback-form" onSubmit={onSubmit} aria-busy={sending} noValidate>
        <p id={`${id}-privacy`} className="pa-help">{t("feedback.privacy")}</p>
        <div className="pa-field">
          <label className="pa-form-label" htmlFor={`${id}-message`}>{t("feedback.message")}</label>
          <textarea id={`${id}-message`} className={field("invalid_message", " feedback-message")}
            value={feedback.message} onChange={(event) => feedback.setMessage(event.target.value)} rows={5}
            maxLength={FEEDBACK_MAX_CHARS * 2}
            readOnly={sending} required aria-describedby={`${id}-privacy ${id}-limit`}
            aria-invalid={feedback.error === "invalid_message"} />
          <p id={`${id}-limit`} className="pa-help">
            {t("feedback.limit").replace("{count}", String(feedback.count))
              .replace("{max}", String(FEEDBACK_MAX_CHARS))}
          </p>
        </div>
        <div className="pa-field">
          <label className="pa-form-label" htmlFor={`${id}-email`}>{t("feedback.replyTo")}</label>
          <input id={`${id}-email`} className={field("invalid_email")} type="email" value={feedback.replyTo}
            onChange={(event) => feedback.setReplyTo(event.target.value)}
            maxLength={254} readOnly={sending} autoComplete="off" spellCheck={false}
            aria-invalid={feedback.error === "invalid_email"} />
        </div>
        <button className="pa-btn pa-btn--primary feedback-send" type="submit" disabled={sending || !feedback.valid}>
          {t(sending ? "feedback.sending" : "feedback.send")}
        </button>
        {feedback.error && <p className="pa-help pa-help--err" role="alert">{t(ERROR_KEYS[feedback.error])}</p>}
        {feedback.status === "sent" && (
          <p className="pa-help feedback-result" role="status">
            {feedback.reference ? b("feedback.sent", { id: feedback.reference }) : t("feedback.sent")}
          </p>
        )}
      </form>
    </section>
  );
}
