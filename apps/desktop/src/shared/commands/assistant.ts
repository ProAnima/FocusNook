import { invoke } from "@tauri-apps/api/core";
import { safeListen } from "./safeListen";

/**
 * The assistant (AS-C6): chat and approval cards. The Rust side holds the device token
 * and talks to the assistant core; the webview sees contract data only. Types mirror
 * `contracts/assistant/api/assistant-api.schema.json` (the parts this screen uses).
 */
export type AssistantReadiness = "ready" | "not_configured" | "signed_out";

export interface AssistantStatus {
  /** False in builds without the `assistant` feature: the app shows no assistant tab. */
  available: boolean;
  readiness?: AssistantReadiness | null;
}

/** Error codes of the assistant commands (`AssistantError` in Rust). */
export type AssistantErrorCode =
  | "not_configured"
  | "signed_out"
  | "unauthenticated"
  | "rate_limited"
  | "quota_exceeded"
  | "conflict"
  | "not_found"
  | "invalid_request"
  | "unavailable"
  | "bad_response";

export interface ConversationSummary {
  id: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
}

export type RiskClass = "read" | "draft" | "reversible" | "outbound" | "destructive";
export type ApprovalState =
  | "proposed"
  | "approved"
  | "executing"
  | "done"
  | "failed"
  | "rejected"
  | "superseded"
  | "expired"
  | "cancelled";

export interface Approval {
  id: string;
  tool: string;
  riskClass: RiskClass;
  origin: "user" | "inbound";
  /** Built by the assistant's code from the exact payload, not by the model. */
  preview: string;
  payloadHash: string;
  state: ApprovalState;
  createdAt: string;
  expiresAt: string;
}

export type TurnStopReason = "end_turn" | "max_tokens" | "refusal" | "context_exhausted" | "cancelled" | "run_limit";
export type TurnFailureCode =
  | "no_model"
  | "model_auth"
  | "model_billing"
  | "model_rate_limit"
  | "model_unavailable"
  | "endpoint_blocked"
  | "internal";

export type TurnEvent =
  | { type: "turn_started"; turnId: string; conversationId: string }
  | { type: "text_delta"; turnId: string; text: string }
  | { type: "tool_started"; turnId: string; callId: string; tool: string; riskClass: RiskClass }
  | { type: "tool_finished"; turnId: string; callId: string; outcome: "ok" | "error" | "awaiting_approval" | "denied" }
  | { type: "approval_requested"; turnId: string; approval: Approval }
  | { type: "turn_completed"; turnId: string; stopReason: TurnStopReason }
  | { type: "turn_failed"; turnId: string; error: TurnFailureCode };

/** A turn event tagged with the client's id, or "the stream broke before the end". */
export type TurnUpdate =
  | { kind: "event"; clientTurnId: string; event: TurnEvent }
  | { kind: "lost"; clientTurnId: string };

export type DeviceEvent =
  | { type: "approval_requested"; turnId: string; approval: Approval }
  | { type: "approval_updated"; approval: Approval };

export interface OutgoingTurn {
  clientTurnId: string;
  conversationId: string | null;
  text: string;
  /** The person's wall clock, `YYYY-MM-DDTHH:MM`, and its offset, `+03:00`. */
  localTime: string;
  utcOffset: string;
}

export const assistantCommands = {
  async status(): Promise<AssistantStatus> {
    return invoke<AssistantStatus>("assistant_status");
  },
  async send(turn: OutgoingTurn): Promise<void> {
    return invoke("assistant_send", { ...turn });
  },
  async cancelTurn(turnId: string): Promise<void> {
    return invoke("assistant_cancel_turn", { turnId });
  },
  async conversations(): Promise<ConversationSummary[]> {
    return invoke<ConversationSummary[]>("assistant_conversations");
  },
  async messages(conversationId: string): Promise<ConversationMessage[]> {
    return invoke<ConversationMessage[]>("assistant_messages", { conversationId });
  },
  async approvals(): Promise<Approval[]> {
    return invoke<Approval[]>("assistant_approvals");
  },
  async decide(approvalId: string, decision: "approve" | "reject", payloadHash: string): Promise<Approval> {
    return invoke<Approval>("assistant_decide", { approvalId, decision, payloadHash });
  },
  async cancelApproval(approvalId: string): Promise<Approval> {
    return invoke<Approval>("assistant_cancel_approval", { approvalId });
  },
  /** Starts the card event stream in Rust (once per process). */
  async watch(): Promise<void> {
    return invoke("assistant_watch");
  },
  onTurn(handler: (update: TurnUpdate) => void) {
    return safeListen<TurnUpdate>("assistant-turn", (event) => handler(event.payload));
  },
  onDeviceEvent(handler: (event: DeviceEvent) => void) {
    return safeListen<DeviceEvent>("assistant-device-event", (event) => handler(event.payload));
  },
  /** The card stream (re)connected: events may have been missed, reload the cards. */
  onEventsConnected(handler: () => void) {
    return safeListen("assistant-events-connected", () => handler());
  },
};

/** The error code of a failed assistant command; anything unexpected counts as unavailable. */
export function assistantErrorCode(error: unknown): AssistantErrorCode {
  const known: readonly AssistantErrorCode[] = [
    "not_configured", "signed_out", "unauthenticated", "rate_limited", "quota_exceeded",
    "conflict", "not_found", "invalid_request", "unavailable", "bad_response",
  ];
  return typeof error === "string" && (known as readonly string[]).includes(error)
    ? (error as AssistantErrorCode)
    : "unavailable";
}
