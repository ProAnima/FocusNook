-- AS-F3: tenants, their data keys, audit log and usage ledger.
--
-- Isolation (metric AM5) has two layers:
--   1. repositories filter every query by tenant_id explicitly;
--   2. row-level security: tenant-scoped transactions run as the NOLOGIN role
--      assistant_tenant with app.tenant_id set (src/adapters/store/postgres/database.ts),
--      so a query that forgets the filter still sees only its own tenant's rows.
-- User content is never stored in the clear: it is sealed with the tenant's data key,
-- which is stored only wrapped by the service master key (docs/assistant-architecture.md).

-- Roles are cluster-wide: another database on the same server may create it concurrently.
DO $$
BEGIN
  CREATE ROLE assistant_tenant NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;
GRANT assistant_tenant TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO assistant_tenant;

CREATE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

-- The directory of tenants is system data (no content); it is read outside tenant scope.
CREATE TABLE tenants (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sync_user_id text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenant_keys (
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  version       integer NOT NULL CHECK (version > 0),
  master_key_id text NOT NULL,
  wrapped_key   bytea NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, version)
);

CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor       text NOT NULL CHECK (actor IN ('user', 'assistant', 'system')),
  action      text NOT NULL,
  outcome     text NOT NULL CHECK (outcome IN ('ok', 'denied', 'failed')),
  target_kind text,
  target_id   text,
  details     bytea
);
CREATE INDEX audit_log_tenant_time ON audit_log (tenant_id, occurred_at DESC, id DESC);

CREATE TABLE usage_ledger (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  occurred_at        timestamptz NOT NULL DEFAULT now(),
  kind               text NOT NULL CHECK (kind IN ('llm', 'stt', 'tts')),
  provider           text NOT NULL,
  model              text NOT NULL,
  input_tokens       integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens      integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cache_read_tokens  integer NOT NULL DEFAULT 0 CHECK (cache_read_tokens >= 0),
  cache_write_tokens integer NOT NULL DEFAULT 0 CHECK (cache_write_tokens >= 0),
  audio_ms           integer NOT NULL DEFAULT 0 CHECK (audio_ms >= 0)
);
CREATE INDEX usage_ledger_tenant_time ON usage_ledger (tenant_id, occurred_at);

-- Row-level security on every table that carries tenant_id
-- (test/architecture/tenantIsolation.test.ts fails if a new one is left out).
ALTER TABLE tenant_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON tenant_keys
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON usage_ledger
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE ON tenant_keys TO assistant_tenant;
GRANT SELECT, INSERT ON audit_log TO assistant_tenant;
GRANT SELECT, INSERT ON usage_ledger TO assistant_tenant;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO assistant_tenant;
