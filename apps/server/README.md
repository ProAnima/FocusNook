# FocusNook Sync Server

Production-oriented VDS sync relay for FocusNook.

The server is intentionally content-blind:

- users and devices are routed server-side;
- sync operations are scoped by authenticated user and profile;
- client payloads are expected to be encrypted before upload;
- payloads and blobs are encrypted again at rest with AES-GCM;
- access tokens are stored only as HMAC-SHA256 hashes.
- duplicate operation and blob ids are strictly idempotent: the same id with different
  content returns `409 Conflict` instead of being silently accepted.

## Deploy

Standalone server with bundled Caddy:

```bash
cd apps/server
sh scripts/generate-env.sh sync.example.com
docker compose --env-file .env up -d --build
```

The compose file includes Caddy. Point DNS for `FOCUSNOOK_DOMAIN` to the VDS,
open ports `80` and `443`, and Caddy will issue TLS certificates automatically.

Existing VDS with nginx already owning `80`/`443`:

```bash
cd apps/server
docker compose -p focusnook --env-file /opt/focusnook/.env -f compose.vds-nginx.yml up -d --build
```

In this mode the Rust server is bound only to `127.0.0.1:${FOCUSNOOK_HOST_PORT:-18080}`.
Put `nginx/focusnook.conf` into `/etc/nginx/sites-available`, enable it, run `nginx -t`,
then reload nginx. The root web page is protected by nginx Basic Auth. `/healthz`,
`/readyz`, `/privacy`, and `/terms` are public; `/v1/*` keeps its API authentication.

Before a controlled update, create a verified backup directly on the operator's
computer. The temporary VDS file is deleted after its SHA-256 is checked:

```powershell
python scripts/backup-vds-local.py `
  --access-file C:\path\to\private-vds-access.txt `
  --destination C:\path\to\FocusNook-backups
```

If the operator already has key-based access in `~/.ssh/config`, prefer the
host alias so no password access file is needed:

```powershell
python scripts/backup-vds-local.py `
  --ssh-host focusnook-vds `
  --destination C:\path\to\FocusNook-backups
```

Both modes require a known host key and fail closed for an unknown server.
This helper requires Python and `paramiko`. Record the printed SHA-256. Then run
the fail-closed deployment wrapper on the VDS as root (or with equivalent Docker
and nginx permissions):

```bash
cd apps/server
FOCUSNOOK_LOCAL_BACKUP_SHA256=<verified-sha256> sh scripts/deploy-vds.sh --apply
```

It validates configuration, requires proof of the verified local backup, builds
the candidate, keeps the previous image and nginx configuration only for the
duration of the deployment, and runs the public smoke test. On failure it restores
both layers automatically. On success the temporary rollback file and superseded
FocusNook image are removed. The compose files intentionally have no backup service
and keep no database dumps on the VDS.

Run `scripts/restore-drill.sh` separately against a temporarily uploaded selected
dump before a release window when a full restore proof is required, then remove the
temporary upload immediately.

## Bootstrap

Create a user with the admin token from `.env`:

```bash
curl -sS https://sync.example.com/v1/admin/users \
  -H "Authorization: Bearer $FOCUSNOOK_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"displayName":"Primary"}'
```

The response contains `userToken` once. For a product-managed desktop build, store it in the
local app-data `sync_providers.json` file outside git:

```json
{
  "server": {
    "endpoint": "https://sync.example.com",
    "userToken": "fnk_user_..."
  }
}
```

The desktop settings UI then shows only a ready/not-ready state and an Enable button. On enable,
the client registers the local device and stores the returned device token in the OS keyring.

Register a device:

```bash
curl -sS https://sync.example.com/v1/devices \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"deviceId":"desktop-device-id","displayName":"Windows desktop","platform":"windows"}'
```

The response contains `deviceToken` once. Sync calls use this token.

Product clients use account auth instead of embedding a user token. The password never reaches the
server (ADR 0012): the client derives an `authKey` from it (Argon2id + HKDF, see
`crates/planner-sync/src/crypto`) and, at registration, sends the account's random data key only
wrapped with a second key the server never sees:

```bash
curl -sS https://sync.example.com/v1/accounts/register \
  -H "Content-Type: application/json" \
  -d '{
    "email":"user@example.com",
    "authKey":"<base64 of 32 bytes>",
    "wrappedDataKey":"<base64: FNK2 | nonce | AES-GCM(KEK, data key)>",
    "kdfVersion":2,
    "displayName":"User",
    "deviceId":"desktop-device-id",
    "deviceName":"Windows desktop",
    "platform":"windows",
    "privacyAccepted":true,
    "privacyPolicyVersion":"2026-07-16"
  }'
```

`/v1/accounts/login` takes `email`, `authKey` and the device fields. Both endpoints return a
one-time `deviceToken`, plus `wrappedDataKey` and `kdfVersion`; clients keep the device token and
the unwrapped data key in the OS credential vault. The server stores an Argon2id hash of the auth
key (column `password_hash`) and the wrapped key; it cannot unwrap it. Repeated failed logins are
locked out per IP/email window. An account created before ADR 0012 has no wrapped key: its login
answers `409` with `{"error":"account_reset_required"}`, and the operator has to delete it before
it can be registered again (nothing is deleted automatically). Errors always carry a stable
`error` code; clients branch on it, never on `message`.

Check operational counters:

```bash
curl -sS https://sync.example.com/v1/admin/stats \
  -H "Authorization: Bearer $FOCUSNOOK_ADMIN_TOKEN"
```

## API

- `GET /healthz` - process is alive.
- `GET /readyz` - database is reachable.
- `GET /privacy` - public privacy policy for the app and store listings.
- `GET /terms` - public user agreement for the app and store listings.
- `GET /v1/admin/stats` - operational counters, admin token required.
- `POST /v1/admin/users` - create a sync user, admin token required.
- `POST /v1/accounts/register` - create a user account and register the current device.
- `POST /v1/accounts/login` - sign in and rotate/register the current device token.
- `DELETE /v1/accounts` - permanently delete the authenticated account and its server data;
  requires a device token and the auth key derived from the current password in
  `{ "authKey": "..." }`.
- `POST /v1/devices` - register or rotate a device token, user token required.
- `POST /v1/sync/exchange` - push local operations and pull remote operations, device token required.
- `GET /v1/sync/events` - long-poll for a sync wakeup signal, device token required.
- `POST /v1/blobs` - upload an encrypted blob, device token required.
- `GET /v1/blobs/:profileId/:blobId` - download an encrypted blob, device token required.
- `POST /internal/v1/devices/introspect` - internal only, see [Internal API](#internal-api).

## Internal API

Endpoints for FocusNook services on the operator's own network. Today there is one
consumer: the assistant (`apps/assistant`, card AS-F4), which accepts FocusNook device
tokens and checks each with the sync server.

- Enabled only when `FOCUSNOOK_INTERNAL_SECRET` is set: at least 32 characters, for
  example `openssl rand -base64 32`. Without it every `/internal/*` request answers `404`.
- The caller sends `Authorization: Bearer <FOCUSNOOK_INTERNAL_SECRET>`. The comparison is
  constant-time over the peppered HMAC, like the admin token. The admin token and device
  tokens are not accepted here.
- `/internal/*` must never be reachable from the internet. The bundled `Caddyfile`
  answers it with `404`, and `nginx/focusnook.conf` does not proxy it (only `/v1/` and
  named public paths).

`POST /internal/v1/devices/introspect` with `{ "token": "<device token>" }`:

- `200 {"active": true, "userId": "<uuid>", "deviceId": "<client device id>"}` — the
  token belongs to a device that is not revoked, and its user is not disabled.
- `200 {"active": false}` — anything else: unknown, rotated by a newer sign-in on the same
  device, revoked, user disabled or account deleted. The answer does not say which.
- Only identifiers are returned: no display names, e-mail, platform or sync data. Reading
  does not update `last_seen_at`. The token travels in the body, never in the URL.

**Revocation.** The assistant caches a positive answer for `ASSISTANT_AUTH_CACHE_TTL_MS`
(30 s by default, 60 s at most). A device that signs in again, is revoked or belongs to a
deleted account therefore loses access to the assistant within a minute.

**Network.** The assistant runs as its own Compose project, so the two projects need a
network they share. On the VDS this is a manual step that has not been run in production
yet:

```bash
docker network create focusnook-internal
docker network connect --alias focusnook-sync focusnook-internal focusnook-server-1
docker network connect focusnook-internal focusnook-assistant-assistant-1
```

Then set `ASSISTANT_SYNC_INTERNAL_URL=http://focusnook-sync:8080` and the same secret in
the assistant's `.env` (`ASSISTANT_SYNC_INTERNAL_SECRET`). Container names depend on the
Compose project name (`docker ps`). Re-run `docker network connect` after a container is
recreated, or declare the network in a Compose override.

## Sync contract

`/v1/sync/exchange` accepts opaque encrypted operation payloads. The server validates size,
ownership, uniqueness, and ordering cursor, but never interprets task/note/reminder content.

The server returns every operation after the client's cursor, including operations that came
from the same device. This is intentional: if a desktop or phone loses local state but keeps
its device token, it can rebuild from the relay. Clients must apply operations idempotently.

Domain conflict handling remains a client concern. The server is a durable relay, not the
source of truth for planner state. Server-level conflicts are reserved for broken sync
invariants, for example reusing the same `operationId` or `blobId` with different content.

`GET /v1/sync/events` lets a client avoid polling `/v1/sync/exchange` on a fixed timer. It
long-polls (`timeoutMs` query param, default `25000`, clamped to `1000`-`30000`) and returns
as soon as another device's exchange call touches the same account. Clients pass the last
observed event cursor as `afterSequence`; this closes the reconnect gap where an event could
otherwise arrive between two long-poll requests:
`{"changed": true, "reason": "...", "sequence": N}`, or `{"changed": false, "reason": null,
"sequence": 0}` on timeout. It is a wakeup signal only - the client still calls
`/v1/sync/exchange` to fetch the actual operations.

The aggregate JSON request limit defaults to 32 MiB. This is deliberately
larger than `FOCUSNOOK_MAX_BLOB_BYTES`: blob bytes are Base64-encoded in JSON,
so a 15 MiB encrypted recording needs roughly 20 MiB on the wire. nginx and
the Axum body limit must stay aligned when either value changes.

## Restore

Stop writers before restoring a dump:

```bash
docker compose --env-file .env stop server
docker compose --env-file .env exec -T postgres pg_restore \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --clean \
  --if-exists \
  < /path/to/local-copy/focusnook-YYYYMMDDTHHMMSSZ.dump
docker compose --env-file .env up -d
```

## Web Admin UI

`GET /` serves a compact monitoring console for operators. It is intentionally separate from
the bearer-token sync API:

- on the nginx VDS profile, the page is first protected by nginx Basic Auth;
- inside the page, a secondary password from `FOCUSNOOK_WEB_SECONDARY_PASSWORD` is required;
- repeated wrong secondary-password attempts are locked out per client IP;
- the web session is in-memory and expires automatically;
- the console shows user count, device count, per-user storage usage, and traffic counters;
- the UI supports dark/light theme and 10 languages.

The console never decrypts or displays planner content. It is operational telemetry only.

For a private sync-only deployment, omit `FOCUSNOOK_LEGAL_NAME` and
`FOCUSNOOK_SUPPORT_EMAIL`. The server still provides login, device, sync,
blob, admin, health, and account-deletion APIs, while `/privacy`, `/terms`,
and self-registration return `404`. Configure the operator name and support
email together to enable public registration. `FOCUSNOOK_LEGAL_TAX_ID` and
`FOCUSNOOK_LEGAL_ADDRESS` are optional metadata and can be added later.

## Tests

`cargo test` runs the unit tests and the route tests that need no database. Route tests
that do need one (for example the internal introspection endpoint) run when
`FOCUSNOOK_TEST_DATABASE_URL=postgres://user:pass@host:port/postgres` is set. Each test
creates its own database, runs the migrations and drops the database at the end. Without
the variable they are skipped. CI sets it, together with `FOCUSNOOK_REQUIRE_DB_TESTS=1`,
which turns a missing database into a failure.

## Production Notes

- Rotate `FOCUSNOOK_ADMIN_TOKEN` after bootstrap if it was exposed in shell history.
- Keep `FOCUSNOOK_WEB_SECONDARY_PASSWORD` different from shell, database, and GitHub passwords.
- Store `.env` outside the repository and database dumps only on the operator's
  local backup storage, not on the VDS.
- Keep TLS termination in Caddy and do not expose the Rust server port publicly.
- Keep Docker JSON log rotation enabled and leave enough stop grace time for an
  in-flight exchange to finish during a controlled deploy.
- For stronger availability than a single VDS, add managed Postgres or streaming replication,
  offsite backups, and an external uptime monitor.
