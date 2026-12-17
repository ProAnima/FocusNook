// Which text explains a chat notice. Explicit maps, never keys glued from codes, so a
// new code fails the type check until it has words in every language.
import type { AssistantErrorCode, TurnFailureCode } from "../../shared/commands/assistant";
import type { ChatNotice } from "../../shared/assistantChat";
import type { TranslationKey } from "../../shared/translations/types";

const FAILURE_TEXT: Record<TurnFailureCode, TranslationKey> = {
  no_model: "assistant.failed.noModel",
  model_auth: "assistant.failed.modelAuth",
  model_billing: "assistant.failed.modelBilling",
  model_rate_limit: "assistant.failed.modelRateLimit",
  model_unavailable: "assistant.failed.modelUnavailable",
  endpoint_blocked: "assistant.failed.endpointBlocked",
  internal: "assistant.failed.internal",
};

const ERROR_TEXT: Partial<Record<AssistantErrorCode, TranslationKey>> = {
  quota_exceeded: "assistant.error.quota",
  conflict: "assistant.error.busy",
  rate_limited: "assistant.error.rateLimited",
  unauthenticated: "assistant.error.unauthenticated",
  signed_out: "assistant.signedOut",
  not_configured: "assistant.notConfigured",
};

export function noticeText(notice: ChatNotice): TranslationKey {
  switch (notice.kind) {
    case "failed":
      return FAILURE_TEXT[notice.code];
    case "error":
      return ERROR_TEXT[notice.code] ?? "assistant.error.unavailable";
    case "lost":
      return "assistant.lost";
    case "stopped":
      if (notice.reason === "cancelled") return "assistant.stopped";
      return notice.reason === "refusal" ? "assistant.refusal" : "assistant.limit";
  }
}
