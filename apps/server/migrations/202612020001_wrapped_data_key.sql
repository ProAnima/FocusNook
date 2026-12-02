-- ADR 0012 (X1): clients send an auth key instead of the password and keep a random
-- data key that only they can unwrap. Rows created before this migration are format 1:
-- password_hash is a hash of the password and there is no wrapped key. Such accounts
-- cannot sign in (409 account_reset_required) until the operator deletes them; nothing
-- is deleted automatically.
ALTER TABLE user_accounts
    ADD COLUMN kdf_version SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN wrapped_data_key TEXT;

ALTER TABLE user_accounts
    ADD CONSTRAINT user_accounts_wrapped_key_from_v2
    CHECK (kdf_version = 1 OR wrapped_data_key IS NOT NULL);
