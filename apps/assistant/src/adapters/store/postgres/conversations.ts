// ConversationStore on PostgreSQL (migrations/0004_conversations.sql). Titles, model
// messages and display texts are sealed with the tenant's data key.
import type { TenantId } from '../../../domain/tenant.ts';
import type {
  ConversationRecord, ConversationStore, NewMessage, TurnEnd, TurnStart, VisibleMessage,
} from '../../../ports/conversations.ts';
import type { LlmMessage } from '../../../ports/llm.ts';
import { asBytes, withTenant, type Database, type SqlClient } from './database.ts';
import type { FieldCipher } from './fieldCipher.ts';

const TITLE = 'conversations.title';
const BODY = 'messages.body';
const TEXT = 'messages.text';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** PostgreSQL's unique_violation: the clientTurnId was used before. */
const UNIQUE_VIOLATION = '23505';

type ConversationRow = { id: string; title: unknown; created_at: Date; updated_at: Date };
type MessageRow = { id: string; role: 'user' | 'assistant'; body: unknown; text: unknown; created_at: Date };

export class PgConversationStore implements ConversationStore {
  readonly #db: Database;
  readonly #cipher: FieldCipher;

  constructor(db: Database, cipher: FieldCipher) {
    this.#db = db;
    this.#cipher = cipher;
  }

  async startTurn(tenantId: TenantId, r: { clientTurnId: string; conversationId: string | null; title: string; at: Date }): Promise<TurnStart> {
    if (r.conversationId !== null && !UUID.test(r.conversationId)) return { kind: 'no_conversation' };
    try {
      return await withTenant(this.#db, tenantId, async (client) => {
        const conversationId = r.conversationId ?? (await this.#create(client, tenantId, r.title, r.at));
        const [row] = await client.query<{ id: string }>(
          `INSERT INTO turns (tenant_id, conversation_id, client_turn_id, created_at)
           SELECT $1, id, $3, $4 FROM conversations WHERE tenant_id = $1 AND id = $2
           RETURNING id::text AS id`,
          [tenantId, conversationId, r.clientTurnId, r.at],
        );
        return row ? { kind: 'started', turnId: row.id, conversationId } : { kind: 'no_conversation' };
      });
    } catch (err) {
      if (isUniqueViolation(err)) return { kind: 'duplicate' };
      throw err;
    }
  }

  async #create(client: SqlClient, tenantId: TenantId, title: string, at: Date): Promise<string> {
    const sealed = await this.#cipher.seal(client, tenantId, TITLE, title);
    const [row] = await client.query<{ id: string }>(
      `INSERT INTO conversations (tenant_id, title, created_at, updated_at) VALUES ($1, $2, $3, $3) RETURNING id::text AS id`,
      [tenantId, sealed, at],
    );
    if (!row) throw new Error('conversation insert returned no row');
    return row.id;
  }

  history(tenantId: TenantId, conversationId: string, maxMessages: number): Promise<LlmMessage[]> {
    if (!UUID.test(conversationId)) return Promise.resolve([]);
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<MessageRow>(
        `SELECT id::text AS id, role, body, text, created_at FROM messages
         WHERE tenant_id = $1 AND conversation_id = $2 ORDER BY seq DESC LIMIT $3`,
        [tenantId, conversationId, maxMessages],
      );
      rows.reverse();
      // Start at a message the person wrote: never in the middle of a tool exchange.
      const start = rows.findIndex((row) => row.role === 'user' && row.text !== null);
      const messages: LlmMessage[] = [];
      for (const row of start < 0 ? [] : rows.slice(start)) {
        messages.push(JSON.parse(await this.#cipher.open(client, tenantId, BODY, asBytes(row.body))) as LlmMessage);
      }
      return messages;
    });
  }

  finishTurn(tenantId: TenantId, t: { turnId: string; conversationId: string; messages: readonly NewMessage[]; end: TurnEnd; at: Date }): Promise<void> {
    return withTenant(this.#db, tenantId, async (client) => {
      for (const m of t.messages) {
        const body = await this.#cipher.seal(client, tenantId, BODY, JSON.stringify(m.message));
        const text = m.text === null ? null : await this.#cipher.seal(client, tenantId, TEXT, m.text);
        await client.query(
          `INSERT INTO messages (tenant_id, conversation_id, turn_id, role, body, text, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [tenantId, t.conversationId, t.turnId, m.message.role, body, text, t.at],
        );
      }
      await client.query(
        `UPDATE turns SET status = $3, stop_reason = $4, failure = $5, finished_at = $6 WHERE tenant_id = $1 AND id = $2`,
        [tenantId, t.turnId, t.end.status, t.end.stopReason, t.end.failure, t.at],
      );
      await client.query('UPDATE conversations SET updated_at = $3 WHERE tenant_id = $1 AND id = $2', [tenantId, t.conversationId, t.at]);
    });
  }

  list(tenantId: TenantId, limit: number): Promise<ConversationRecord[]> {
    return withTenant(this.#db, tenantId, async (client) => {
      const rows = await client.query<ConversationRow>(
        `SELECT id::text AS id, title, created_at, updated_at FROM conversations
         WHERE tenant_id = $1 ORDER BY updated_at DESC, id LIMIT $2`,
        [tenantId, limit],
      );
      const records: ConversationRecord[] = [];
      for (const row of rows) {
        const title = row.title === null ? null : await this.#cipher.open(client, tenantId, TITLE, asBytes(row.title));
        records.push({ id: row.id, title, createdAt: row.created_at, updatedAt: row.updated_at });
      }
      return records;
    });
  }

  messages(tenantId: TenantId, conversationId: string, limit: number): Promise<VisibleMessage[] | null> {
    if (!UUID.test(conversationId)) return Promise.resolve(null);
    return withTenant(this.#db, tenantId, async (client) => {
      const known = await client.query('SELECT 1 FROM conversations WHERE tenant_id = $1 AND id = $2', [tenantId, conversationId]);
      if (known.length === 0) return null;
      const rows = await client.query<MessageRow>(
        `SELECT id::text AS id, role, body, text, created_at FROM messages
         WHERE tenant_id = $1 AND conversation_id = $2 AND text IS NOT NULL ORDER BY seq DESC LIMIT $3`,
        [tenantId, conversationId, limit],
      );
      const visible: VisibleMessage[] = [];
      for (const row of rows.reverse()) {
        const text = await this.#cipher.open(client, tenantId, TEXT, asBytes(row.text));
        visible.push({ id: row.id, conversationId, role: row.role, text, createdAt: row.created_at });
      }
      return visible;
    });
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === UNIQUE_VIOLATION;
}
