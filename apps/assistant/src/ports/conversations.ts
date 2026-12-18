// Port to stored conversations (AS-C5, migrations/0004_conversations.sql). Titles,
// model messages and display texts are user content: the store keeps them encrypted
// with the tenant key.
import type { TenantId } from '../domain/tenant.ts';
import type { LlmMessage } from './llm.ts';

export type ConversationRecord = {
  readonly id: string;
  readonly title: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
};

/** A message the person sees: their words or the assistant's answer. */
export type VisibleMessage = {
  readonly id: string;
  readonly conversationId: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly createdAt: Date;
};

/** One model message of a turn; `text` is set when the person should see it. */
export type NewMessage = { readonly message: LlmMessage; readonly text: string | null };

export type TurnStart =
  | { readonly kind: 'started'; readonly turnId: string; readonly conversationId: string }
  /** The clientTurnId was used before: a retried request, never run twice. */
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'no_conversation' };

export type TurnEnd = {
  readonly status: 'completed' | 'failed';
  readonly stopReason: string | null;
  readonly failure: string | null;
};

export interface ConversationStore {
  /** Starts a turn, creating the conversation when `conversationId` is null. */
  startTurn(tenantId: TenantId, request: {
    readonly clientTurnId: string;
    readonly conversationId: string | null;
    readonly title: string;
    readonly at: Date;
  }): Promise<TurnStart>;
  /** Model history for the next turn: the newest messages, never starting mid-exchange. */
  history(tenantId: TenantId, conversationId: string, maxMessages: number): Promise<LlmMessage[]>;
  /** Saves a finished turn: its messages, its end and the conversation's `updatedAt`. */
  finishTurn(tenantId: TenantId, turn: {
    readonly turnId: string;
    readonly conversationId: string;
    readonly messages: readonly NewMessage[];
    readonly end: TurnEnd;
    readonly at: Date;
  }): Promise<void>;
  /** Newest first. */
  list(tenantId: TenantId, limit: number): Promise<ConversationRecord[]>;
  /** Oldest first; null for an unknown conversation. */
  messages(tenantId: TenantId, conversationId: string, limit: number): Promise<VisibleMessage[] | null>;
}
