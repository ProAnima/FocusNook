import { useRef, useState } from "react";
import { feedbackCommands, type FeedbackError } from "./commands/feedback";
import { runWithUpdateDraftGuard, useUpdateDraftGuard } from "./useUpdateDraftGuard";

export const FEEDBACK_MAX_CHARS = 4000;

function feedbackError(error: unknown): FeedbackError {
  switch (error) {
    case "invalid_message": case "invalid_email": case "rate_limited": case "unavailable":
      return error;
    default:
      return "failed";
  }
}

export function useFeedback() {
  const [message, setMessage] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<FeedbackError | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const busy = useRef(false);
  useUpdateDraftGuard(message.length > 0 || replyTo.length > 0 || status === "sending");
  const count = Array.from(message).length;
  const valid = message.trim().length > 0 && count <= FEEDBACK_MAX_CHARS;

  async function submit() {
    if (busy.current) return;
    setError(null);
    if (!valid) { setError("invalid_message"); return; }
    busy.current = true;
    setStatus("sending");
    try {
      const id = await runWithUpdateDraftGuard(() => feedbackCommands.submit(message.trim(), replyTo.trim() || null));
      setReference(id ?? null);
      setMessage("");
      setReplyTo("");
      setStatus("sent");
    } catch (error) {
      setError(feedbackError(error));
      setStatus("idle");
    } finally {
      busy.current = false;
    }
  }

  return { message, setMessage, replyTo, setReplyTo, status, reference, error, count, valid, submit };
}
