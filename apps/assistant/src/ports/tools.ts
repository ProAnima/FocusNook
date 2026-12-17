// Port to the tools a run may call: the planner (planner-bridge after AS-F6), studio MCP
// servers, connectors. The host knows schemas and risk classes; the loop decides.
import type { RiskClass } from '../domain/toolPolicy.ts';
import type { LlmToolSpec } from './llm.ts';

export type ToolDescriptor = LlmToolSpec & { readonly risk: RiskClass };

export const TOOL_ERROR_CODES = [
  'invalid_input', // the input does not match the tool's schema
  'not_found', // the referenced record does not exist
  'conflict', // the record changed meanwhile
  'unavailable', // the service behind the tool did not answer
  'timeout',
  'cancelled',
  'awaiting_approval', // the call needs the person's approval (ADR 0007)
  'unknown_tool',
  'failed',
] as const;
export type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number];

/** `content` is the tool's answer as text (JSON for planner tools): untrusted data. */
export type ToolResult =
  | { readonly ok: true; readonly content: string }
  | { readonly ok: false; readonly code: ToolErrorCode };

export type ToolCallOptions = { readonly idempotencyKey?: string };

export interface ToolHost {
  /** Tools enabled for this run, in a stable order (part of the cached prompt prefix). */
  descriptors(): readonly ToolDescriptor[];
  /** Checks the input against the tool's schema; never runs anything. */
  validate(tool: string, input: unknown): boolean;
  /**
   * Runs a call. Must honour `signal`: the loop aborts on cancel and on timeout. An
   * approved call carries the approval id as `idempotencyKey`; a host whose service
   * accepts such a key passes it on, so a retried send is not sent twice.
   */
  call(tool: string, input: unknown, signal: AbortSignal, options?: ToolCallOptions): Promise<ToolResult>;
}
