import { useId, type FormEvent } from "react";
import { FEEDBACK_MAX_CHARS, useFeedback } from "../../shared/useFeedback";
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
  const sending = feedback.status === "sending";
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void feedback.submit();
  }
  return (
    <section className="settings-group feedback-section" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="settings-group-label">{t("feedback.title")}</h3>
      <p id={`${id}-privacy`} className="feedback-hint">{t("feedback.privacy")}</p>
      <form className="feedback-form" onSubmit={onSubmit} aria-busy={sending} noValidate>
        <label htmlFor={`${id}-message`}>{t("feedback.message")}</label>
        <textarea id={`${id}-message`} value={feedback.message}
          onChange={(event) => feedback.setMessage(event.target.value)} rows={5}
          maxLength={FEEDBACK_MAX_CHARS * 2}
          readOnly={sending} required aria-describedby={`${id}-privacy ${id}-limit`}
          aria-invalid={feedback.error === "invalid_message"} />
        <p id={`${id}-limit`} className="feedback-hint">
          {t("feedback.limit").replace("{count}", String(feedback.count))
            .replace("{max}", String(FEEDBACK_MAX_CHARS))}
        </p>
        <label htmlFor={`${id}-email`}>{t("feedback.replyTo")}</label>
        <input id={`${id}-email`} type="email" value={feedback.replyTo}
          onChange={(event) => feedback.setReplyTo(event.target.value)}
          maxLength={254} readOnly={sending} autoComplete="off" spellCheck={false}
          aria-invalid={feedback.error === "invalid_email"} />
        <button className="feedback-send" type="submit" disabled={sending || !feedback.valid}>
          {t(sending ? "feedback.sending" : "feedback.send")}
        </button>
        {feedback.error && <p className="feedback-error" role="alert">{t(ERROR_KEYS[feedback.error])}</p>}
        {feedback.status === "sent" && <p className="feedback-result" role="status">{t("feedback.sent")}</p>}
      </form>
    </section>
  );
}
