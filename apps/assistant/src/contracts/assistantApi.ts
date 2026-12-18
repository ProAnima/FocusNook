// GENERATED from contracts/assistant/api/assistant-api.schema.json — do not edit.
// Regenerate: npm run contracts:generate (apps/assistant). ADR 0010.
/* eslint-disable */

/**
 * Identifier: a UUID in canonical lower-case form (no braces, no urn:uuid: prefix), so one id has one spelling.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "Id".
 */
export type Id = string;
/**
 * RFC 3339 date-time in UTC.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "Timestamp".
 */
export type Timestamp = string;
/**
 * quota_exceeded: the tenant used its model budget for today (UTC); conflict: the request no longer fits the state (a repeated clientTurnId, a running turn, a decided approval).
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ApiErrorCode".
 */
export type ApiErrorCode =
  | 'unauthenticated'
  | 'rate_limited'
  | 'auth_unavailable'
  | 'invalid_request'
  | 'not_found'
  | 'conflict'
  | 'quota_exceeded'
  | 'internal';
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "MessageRole".
 */
export type MessageRole = 'user' | 'assistant';
/**
 * run_limit: the run hit its step, tool-call or time limit (docs/assistant-agent.md §3) and stopped.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TurnStopReason".
 */
export type TurnStopReason = 'end_turn' | 'max_tokens' | 'refusal' | 'context_exhausted' | 'cancelled' | 'run_limit';
/**
 * Why a turn failed; the client maps each code to a localized message.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TurnFailureCode".
 */
export type TurnFailureCode =
  | 'no_model'
  | 'model_auth'
  | 'model_billing'
  | 'model_rate_limit'
  | 'model_unavailable'
  | 'endpoint_blocked'
  | 'internal';
/**
 * Risk class of a tool (ADR 0007). Unknown tools are outbound.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "RiskClass".
 */
export type RiskClass = 'read' | 'draft' | 'reversible' | 'outbound' | 'destructive';
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ToolOutcome".
 */
export type ToolOutcome = 'ok' | 'error' | 'awaiting_approval' | 'denied';
/**
 * Who started the run (ADR 0007): the user, or inbound content.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "RunOrigin".
 */
export type RunOrigin = 'user' | 'inbound';
/**
 * SHA-256 of the canonical tool payload, lowercase hex.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "PayloadHash".
 */
export type PayloadHash = string;
/**
 * State machine of ADR 0007.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ApprovalState".
 */
export type ApprovalState =
  'proposed' | 'approved' | 'executing' | 'done' | 'failed' | 'rejected' | 'superseded' | 'expired' | 'cancelled';
/**
 * One event of the response stream of a turn, discriminated by `type`.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TurnEvent".
 */
export type TurnEvent =
  TurnStarted | TextDelta | ToolStarted | ToolFinished | ApprovalRequested | TurnCompleted | TurnFailed;
/**
 * GET /v1/events: a text/event-stream of these for all devices of the account, discriminated by `type`. Carries ids and states, never message text.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "DeviceEvent".
 */
export type DeviceEvent = ApprovalRequested | ApprovalUpdated;
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ConnectionKind".
 */
export type ConnectionKind = 'email' | 'telegram' | 'clickup' | 'slack' | 'whatsapp_business';
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ConnectionStatus".
 */
export type ConnectionStatus = 'active' | 'needs_reauth' | 'disabled';
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TriageLabel".
 */
export type TriageLabel = 'pending' | 'important' | 'routine' | 'ignored';
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ProviderKind".
 */
export type ProviderKind = 'anthropic' | 'openai' | 'openai_compatible';
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ModelPurpose".
 */
export type ModelPurpose = 'chat' | 'voice' | 'triage';

/**
 * Request and response bodies of the assistant HTTP/WebSocket API (AS-F2). Source of truth: TypeScript and Rust types are generated from this file (docs/adr/0010-assistant-contract-codegen.md).
 */
export interface FocusNookAssistantAPI {}
/**
 * GET /v1/me: who the API sees.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "Me".
 */
export interface Me {
  tenantId: Id;
  deviceId: string;
}
/**
 * Body of every non-2xx answer. A code, never provider or user text.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ApiError".
 */
export interface ApiError {
  error: ApiErrorCode;
  /**
   * For invalid_request: the offending field.
   */
  field?: string;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ConversationSummary".
 */
export interface ConversationSummary {
  id: Id;
  title?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ConversationMessage".
 */
export interface ConversationMessage {
  id: Id;
  conversationId: Id;
  role: MessageRole;
  text: string;
  createdAt: Timestamp;
}
/**
 * POST /v1/turns: a user turn; the answer is a text/event-stream of TurnEvent. clientTurnId makes a retried request idempotent: a repeat gets 409 (429 once today's budget is spent), never a second run. localTime and utcOffset are the person's clock: the server has no other source of their time zone.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "UserTurnRequest".
 */
export interface UserTurnRequest {
  clientTurnId: Id;
  /**
   * Identifier: a UUID in canonical lower-case form (no braces, no urn:uuid: prefix), so one id has one spelling.
   */
  conversationId?: string;
  text: string;
  /**
   * The person's local date and time, minutes precision.
   */
  localTime: string;
  /**
   * Offset of the person's zone from UTC.
   */
  utcOffset: string;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TurnStarted".
 */
export interface TurnStarted {
  type: 'turn_started';
  turnId: Id;
  conversationId: Id;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TextDelta".
 */
export interface TextDelta {
  type: 'text_delta';
  turnId: Id;
  text: string;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ToolStarted".
 */
export interface ToolStarted {
  type: 'tool_started';
  turnId: Id;
  callId: string;
  tool: string;
  riskClass: RiskClass;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ToolFinished".
 */
export interface ToolFinished {
  type: 'tool_finished';
  turnId: Id;
  callId: string;
  outcome: ToolOutcome;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ApprovalRequested".
 */
export interface ApprovalRequested {
  type: 'approval_requested';
  turnId: Id;
  approval: Approval;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "Approval".
 */
export interface Approval {
  id: Id;
  tool: string;
  riskClass: RiskClass;
  origin: RunOrigin;
  /**
   * What exactly will happen, for the user to read.
   */
  preview: string;
  payloadHash: PayloadHash;
  state: ApprovalState;
  createdAt: Timestamp;
  expiresAt: Timestamp;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TurnCompleted".
 */
export interface TurnCompleted {
  type: 'turn_completed';
  turnId: Id;
  stopReason: TurnStopReason;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "TurnFailed".
 */
export interface TurnFailed {
  type: 'turn_failed';
  turnId: Id;
  error: TurnFailureCode;
}
/**
 * The user's decision. payloadHash must match the approval being decided.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ApprovalDecision".
 */
export interface ApprovalDecision {
  decision: 'approve' | 'reject';
  payloadHash: PayloadHash;
}
/**
 * An approval card changed state (decided on any device, expired, executed): clients replace their copy.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ApprovalUpdated".
 */
export interface ApprovalUpdated {
  type: 'approval_updated';
  approval: Approval;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ConnectionSummary".
 */
export interface ConnectionSummary {
  id: Id;
  kind: ConnectionKind;
  status: ConnectionStatus;
  createdAt: Timestamp;
}
/**
 * Something that arrived through a connection. Content stays on the server; the client fetches details by id.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "InboundEvent".
 */
export interface InboundEvent {
  id: Id;
  connectionId: Id;
  kind: ConnectionKind;
  receivedAt: Timestamp;
  triage: TriageLabel;
}
/**
 * Adding the user's own provider key. baseUrl only for openai_compatible (https).
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "CredentialInput".
 */
export interface CredentialInput {
  kind: ProviderKind;
  apiKey: string;
  baseUrl?: string;
}
/**
 * A stored key as the client sees it: never the key, only its last characters.
 *
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "CredentialSummary".
 */
export interface CredentialSummary {
  id: Id;
  kind: ProviderKind;
  baseUrl: string | null;
  hint: string;
  status: 'valid' | 'invalid';
  verifiedAt: Timestamp;
  createdAt: Timestamp;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "AddedCredential".
 */
export interface AddedCredential {
  credential: CredentialSummary;
  /**
   * @maxItems 500
   */
  models: string[];
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ModelProfileInput".
 */
export interface ModelProfileInput {
  purpose: ModelPurpose;
  credentialId: Id;
  model: string;
}
/**
 * This interface was referenced by `FocusNookAssistantAPI`'s JSON-Schema
 * via the `definition` "ModelProfile".
 */
export interface ModelProfile {
  purpose: ModelPurpose;
  credentialId: Id;
  model: string;
  updatedAt: Timestamp;
}
