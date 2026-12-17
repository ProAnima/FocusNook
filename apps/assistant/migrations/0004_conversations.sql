-- AS-C5: conversations, their turns and messages.
--
-- messages.body is one model message (LlmMessage as JSON: what the model sees again
-- next turn); messages.text is what the person sees (their words, the assistant's
-- answer), NULL for tool exchanges. Both, and the title, are sealed with the tenant's
-- data key (FieldCipher: conversations.title, messages.body, messages.text).
-- turns.client_turn_id makes a retried POST /v1/turns idempotent.

CREATE TABLE conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  title      bytea,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (tenant_id, id)
);
CREATE INDEX conversations_recent ON conversations (tenant_id, updated_at DESC);

CREATE TABLE turns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  conversation_id uuid NOT NULL,
  client_turn_id  uuid NOT NULL,
  status          text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  stop_reason     text CHECK (char_length(stop_reason) <= 64),
  failure         text CHECK (char_length(failure) <= 64),
  created_at      timestamptz NOT NULL,
  finished_at     timestamptz,
  UNIQUE (tenant_id, client_turn_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq             bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id       uuid NOT NULL,
  conversation_id uuid NOT NULL,
  turn_id         uuid NOT NULL,
  role            text NOT NULL CHECK (role IN ('user', 'assistant')),
  body            bytea NOT NULL,
  text            bytea,
  created_at      timestamptz NOT NULL,
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES conversations (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, turn_id) REFERENCES turns (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX messages_conversation ON messages (tenant_id, conversation_id, seq);

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON conversations
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON turns
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON messages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON conversations TO assistant_tenant;
GRANT SELECT, INSERT, UPDATE ON turns TO assistant_tenant;
GRANT SELECT, INSERT ON messages TO assistant_tenant;
