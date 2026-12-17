-- AS-C4: approvals of ADR 0007. A call the policy does not let run waits here for the
-- person's decision. payload (the canonical JSON that will run) and preview (the card
-- text) may quote user content and are sealed with the tenant's data key (FieldCipher,
-- columns approvals.payload / approvals.preview); payload_hash, tool, classes and
-- states are machine values. conversation_id and turn_id point at the conversation
-- tables of AS-C5 and carry no foreign key yet.

CREATE TABLE approvals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  conversation_id text NOT NULL CHECK (char_length(conversation_id) BETWEEN 1 AND 200),
  turn_id         text NOT NULL CHECK (char_length(turn_id) BETWEEN 1 AND 200),
  tool            text NOT NULL CHECK (char_length(tool) BETWEEN 1 AND 200),
  risk_class      text NOT NULL CHECK (risk_class IN ('read', 'draft', 'reversible', 'outbound', 'destructive')),
  origin          text NOT NULL CHECK (origin IN ('user', 'inbound')),
  channel         text NOT NULL CHECK (channel IN ('text', 'voice')),
  payload         bytea NOT NULL,
  preview         bytea NOT NULL,
  payload_hash    text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  state           text NOT NULL DEFAULT 'proposed' CHECK (state IN (
                    'proposed', 'approved', 'executing', 'done', 'failed',
                    'rejected', 'superseded', 'expired', 'cancelled')),
  created_at      timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  execute_after   timestamptz,
  decided_at      timestamptz,
  finished_at     timestamptz,
  outcome         text CHECK (char_length(outcome) <= 64)
);
CREATE INDEX approvals_open ON approvals (tenant_id, created_at) WHERE state IN ('proposed', 'approved');

ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON approvals
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- No DELETE: a card leaves the feed by its state; rows go with the tenant.
GRANT SELECT, INSERT, UPDATE ON approvals TO assistant_tenant;
