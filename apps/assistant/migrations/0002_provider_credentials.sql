-- AS-C2: the user's own provider keys and the model chosen for each purpose (ADR 0004).
--
-- The key is sealed with the tenant's data key (FieldCipher, column
-- provider_credentials.secret); only a short hint of it is kept in the clear.
-- base_url is the endpoint of an OpenAI-compatible provider: configuration, not content.

CREATE TABLE provider_credentials (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('anthropic', 'openai', 'openai_compatible')),
  base_url    text CHECK ((kind = 'openai_compatible') = (base_url IS NOT NULL)),
  secret      bytea NOT NULL,
  secret_hint text NOT NULL,
  status      text NOT NULL CHECK (status IN ('valid', 'invalid')),
  verified_at timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite key below: a profile can only use its own tenant's key.
  UNIQUE (tenant_id, id)
);
CREATE INDEX provider_credentials_tenant ON provider_credentials (tenant_id, created_at);

CREATE TABLE model_profiles (
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  purpose       text NOT NULL CHECK (purpose IN ('chat', 'voice', 'triage')),
  credential_id uuid NOT NULL,
  model         text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, purpose),
  -- Removing a key removes the profiles that used it.
  FOREIGN KEY (tenant_id, credential_id) REFERENCES provider_credentials (tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE provider_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON provider_credentials
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON model_profiles
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON provider_credentials TO assistant_tenant;
GRANT SELECT, INSERT, UPDATE, DELETE ON model_profiles TO assistant_tenant;
