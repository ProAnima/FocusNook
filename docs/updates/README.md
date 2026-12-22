# FocusNook update integration and operations

Exact provisioning commands and future candidate/publication sequence are in
[hub-operations.md](hub-operations.md). The current Hub has no local asset upload;
an empty project can be provisioned and return 204 without publishing a release.

This feature is implemented independently of sync, account state and vault storage.
The coordinator owns shared-file registration and release evidence. No release,
deployment, signing identity or remote configuration was created by this change.

## Integration owned by the coordinator

In `apps/desktop/src-tauri/Cargo.toml`, under `[dependencies]`, add:

```toml
minisign-verify = "0.2.5"
semver = "1"
```

`semver` is already a transitive dependency. The small minisign verifier avoids
loading the entire installer into memory. No updater JS/plugin dependency is
required. Regenerate Cargo.lock normally; do not use the temporary test harness's
lockfile (it resolved newer dependencies than the application).

In `src-tauri/src/commands/mod.rs`: `pub mod updates;`.
In `src-tauri/src/lib.rs`: `mod updates;`, and add
`.manage(updates::UpdatesState::default())` to the builder before `setup`.
Add these six entries to `generate_handler!`:

```rust
commands::updates::update_status,
commands::updates::check_for_updates,
commands::updates::download_update,
commands::updates::cancel_update_download,
commands::updates::install_update,
commands::updates::open_update_download,
```

In `src/shared/commands/index.ts`, import `updatesCommands` from `./updates` and
add `updates: updatesCommands` to `commands`. The hook uses this registered facade.

Mount `useUpdates()` exactly once in the persistent main-window shell, outside
Settings and AccountGate. Do not mount in reminder-alert windows. A timer starts
one check ten seconds after mounting, survives Settings being closed and does
not repeat on a shell remount. On Windows a valid offer downloads in the
background. Rendering and other commands do not await that network request.

Pass the same model to these two components:

```tsx
<UpdateSectionNotice updates={updates} t={t} prepareForInstall={prepareForInstall} />
<UpdateSection updates={updates} t={t} prepareForInstall={prepareForInstall} />
```

`prepareForInstall: () => Promise<boolean>` is mandatory. It must durably save
every open editor/composer draft, await in-flight saves and prevent new edits
while preparing to exit; return false (or throw) if that is not possible. An
unconditional `true` does not satisfy this contract. A refusal keeps the app
running and displays the localized draft warning in both section and notice.
No check, download or timer calls installation. Only the explicit install button
calls this callback and then the install command.

`UpdateSection.tsx` imports its own token-based CSS. If the shell can render the
notice without ever importing the section, import `UpdateSection.css` there too.
Merge all keys from the external `update-locales.json` into all ten dictionaries
before passing the repository's typed `t`. No existing translations were edited
by the update agent. The external file is at
`C:/Users/Ян/.codex/scratch/focusnook-updates/update-locales.json`.

Update `docs/code-structure.md` for the new module and the appropriate release
checklist only after the coordinator performs the installation/device checks.
Follow `docs/releases/update-data-safety.md`; these tests do not replace it.

## Trust, transport and data preservation

The only discovery endpoint is
`https://hub.proanima.net/v1/focusnook/update/{os}/{arch}/{current}`. No sync token,
e-mail, account id or install id is attached. Normal network metadata and app
version/platform reach Hub. Startup failures have no toast or error banner;
Settings can show a localized status and retry.

Hub returns its Tauri-compatible `latest.json`, including an extra `focusnook`
object with base64 `payload` bytes and a Tauri-base64 minisign `signature`.
The client authenticates those exact bytes before deserializing the inner
manifest. It ignores unsigned outer versions, notes, URLs and signatures.
Hub's platform-URL rewrite leaves this object intact. The inner object is:

```json
{
  "schema": 1,
  "app": "com.proanima.focusnook",
  "channel": "stable",
  "version": "0.1.17",
  "expiresAt": 1800000000,
  "platforms": {
    "windows-x86_64": {
      "url": "https://hub.proanima.net/v1/focusnook/download/0.1.17/FocusNook_0.1.17_x64-setup.exe",
      "size": 1,
      "sha256": "a 64-character SHA-256 hex digest generated from the real artifact",
      "kind": "windows"
    }
  }
}
```

The JSON above illustrates the schema, **not** a publishable manifest. Always
use the scripts against actual artifacts. The signature authenticates the
version, app id, expiry, package origin, size and digest as a unit. Equal/older
versions, prereleases/build metadata, wrong app/channel/schema, missing target,
expired metadata and invalid signatures fail closed. The package is authenticated
by the digest inside this signed manifest; its separate Tauri `.sig` is also
verified by the packaging gate and retained for conventional Tauri compatibility.

Only HTTPS is used. Discovery has a 20-second deadline; downloads have a
10-second connect timeout and 300-second overall deadline. Wrapper body is capped
at 64 KiB even without Content-Length; a package is capped at 160 MiB and its
signed exact size. Redirects are limited to four and to Hub, github.com,
release-assets.githubusercontent.com and objects.githubusercontent.com. HTTP,
credentials, nonstandard ports, fragments and arbitrary hosts are rejected.
No authorization header or presigned URL is persisted or logged.

Downloads stream into a random, exclusive `.part` file under the dedicated
`app_cache_dir()/focusnook-updater` directory. Partial failures/cancellation
remove that file. Cancellation is observed at chunk boundaries; an unresponsive
network can take up to the overall deadline to return. On completion the file
is flushed, checked for exact length/hash, and renamed to `.exe`. Before launch
it is checked again while Windows denies write/delete sharing. Startup/retry
cache cleanup only removes this feature's flat UUID `.part`/`.exe` files.
Vaults, profile registries, OS key storage, DB migrations and sync are not touched.

The Windows installer is per-user ProAnima Setup, the studio's shared installer
([ADR 0020](../adr/0020-windows-installer-proanima-setup.md)), launched with
`/P /UPDATE /R` (Tauri's passive update flags, which ProAnima Setup honors:
no window, the same folder, the app restarted).
Only successful process creation leads to `app.exit(0)`. Spawn/hash failures
leave the app running. An update never touches the app data: ProAnima Setup
removes it only from its uninstall window, by a switch that is off by default.
No uninstall/clear/rollback operation is issued. A bad migration in a future signed release still requires release QA;
the updater cannot undo application-schema migrations.

One work lock rejects concurrent checks/downloads/installs. Status/progress use
a separate short lock. Manual checks have a 30-second minimum interval;
automatic retries are bounded to 15 minutes after failure and six hours after
success. The frontend initiates only one automatic check per launch.

## Signing and local candidate preparation

An operator must supply a permanent **separate FocusNook** minisign/Tauri signing
identity. The coordinator owns the canonical tracked `src-tauri/updates.pub`.
Never reuse Sketchover's identity. Do not generate it implicitly in
scripts or place private material in this repository. A missing public key
produces `not_configured`; there is no unsigned fallback or fake key.

Normal and CI builds embed `src-tauri/updates.pub` via `include_str!`, reproducibly.
A nonempty compile-time `FOCUSNOOK_UPDATE_PUBLIC_KEY` overrides it when explicitly
needed. Both accept a raw minisign public-key file, its raw base64 key, or Tauri's
base64-encoded public-key file. Rust tracks the included file and `option_env!`
dependency. Changing the runtime environment after compilation cannot change
the embedded key. Both packaging scripts use the same canonical fallback when
the override is absent. Keep the same public key for subsequent releases. Key rotation requires
a deliberately designed signed bridge release; it is not implemented here.

**The key since 0.1.24** (2026-12-22): minisign key id `CBAC74EC8D132F29`, made at
the owner's request with `tauri signer generate`. Its secret and password are on
the release host beside the studio's other updater keys
(`%USERPROFILE%\.tauri\focusnook-updater.key` and `focusnook-updater.password`),
never in this repository. The owner must keep an offline copy of the three
`focusnook-updater.*` files (a password manager or an encrypted drive): without
the secret no further update can be signed for copies that trust this key. The key embedded up to
0.1.23 (`CAD9CC1CCEE7F7AB`) had no secret anyone held, so no update was ever signed
with it and no bridge release is possible: a copy of 0.1.23 or earlier moves to
0.1.24 by one manual install (its updater refuses the new signature, as it must),
and updates through Hub work from 0.1.24 on.

Keep the matching secret in `TAURI_SIGNING_PRIVATE_KEY` or
`TAURI_SIGNING_PRIVATE_KEY_PATH`, and its password in
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` as needed. Tauri's signer reads these itself;
the scripts do not print or embed them. Install the standard `minisign` verifier
CLI on the packaging host. Public signature verification is mandatory.

From `apps/desktop`, after the parent aligns version files to 0.1.17:

```powershell
./scripts/updates/build-windows.ps1
./scripts/updates/new-candidate.ps1 -WindowsInstaller <FocusNook-Setup-version.exe> -OutputDirectory <fresh-candidate-directory>
```

The build script requires a valid public-key configuration and existing signer,
builds the app with `tauri build --no-bundle` and packs it with
`scripts/windows-setup.mjs` (per-user ProAnima Setup).
It does not modify versions. `new-candidate.ps1` verifies the installer ProductVersion,
copies real artifacts, creates the expiring inner payload, signs the copied
packages/payload, verifies all signatures against the FocusNook public key using
minisign, then assembles `latest.json`. A wrong signer or changed package fails
before a manifest is emitted. Existing candidate payloads are not overwritten.

Default metadata validity is 30 days (`-ValidDays`, range 1–90). Before expiry,
the operator must issue a newly signed manifest and refresh Hub's release cache;
otherwise a client correctly refuses the expired offer. Do not reuse a version
for different binaries. Publish artifacts only after all installation gates pass.

## Android variants

No REQUEST_INSTALL_PACKAGES, FileProvider or silent installation is introduced.
Android's own installer enforces the app-signing certificate. The in-app updater
does not claim to hash or install an APK downloaded by an external browser.

Build direct-distribution Android with `FOCUSNOOK_ANDROID_UPDATE_MODE=manual`
(also the default). It selects the signed `android-universal` entry, kind
`manual`, and opens its immutable HTTPS Hub APK link only after a click. The
UI explicitly describes browser download and manual system installation. Never
advise uninstalling, clearing storage or replacing a certificate to bypass a
rejected upgrade.

Build store artifacts with `FOCUSNOOK_ANDROID_UPDATE_MODE=store` before cargo
compilation. They select `android-store`, kind `store`, and open the signed store
listing. Missing store metadata fails closed. Supported HTTPS listings are
RuStore's exact `com.proanima.focusnook` page, AppGallery `/app/...`, and Google
Play's exact application id; the operator must supply the actual reviewed listing.
This is a store-opening flow, not an SDK in-app update or installation claim.

Pass `-AndroidApk <release-apk> -AndroidExpectedCertificateSha256 <permanent-cert-digest>
-PreviousAndroidVersionCode <last-distributed-code>` to `new-candidate.ps1` to add
a manual APK. It runs the existing artifact verifier, then verifies the permanent
certificate, higher versionCode and matching versionName. Pass
`-AndroidStoreUrl <actual-listing-url>` to include the separate store target.
Both may be included in the same signed payload. The caller must have built each
APK with the appropriate compiled mode; this does not change manifest permissions.

## Existing Hub findings (read-only inspection, 2026-11-15)

Sketchover reads
`https://hub.proanima.net/v1/sketchover/update/{target}/{arch}/{current_version}`;
its CI builds and signs assets into a GitHub draft, then a person publishes and
promotes stable. FocusNook reuses that lifecycle, not its key or installer.

VDS `/opt/pas-hub/build-website-20261011/src/releases.rs` confirms generic project
routes, GitHub `latest.json` ingestion, channel promotion, rollout, immutable
asset lookup and redirects (including private GitHub assets without exposing
the server token). `rewrite()` only changes `platforms.*.url`, leaving the signed
FocusNook envelope intact. `latest.json` ingestion requires downloadable outer
platforms to contain both URL and signature; the candidate generator supplies
them. Hub does not need to sign or decrypt anything.

The FocusNook discovery URL returned 404 during inspection. The operator must
register/configure Hub project id `focusnook`, set its GitHub repository and
server-side GitHub access if private, enable updates, upload/publish the verified
assets and promote the version to stable. Without install identifiers, Hub
currently offers a release only when rollout is 100%; use pause for emergency
stop. These actions require no FocusNook sync-server rollout. This agent did
not perform any of them and did not inspect environment files or credentials.

## Validation and remaining evidence

Scoped frontend commands: Vitest on `useUpdates.test.tsx` and
`UpdateSection.test.tsx`, ESLint on new updater files, and `tsc --noEmit`.
Rust domain and command modules compiled in an external harness; domain unit
tests and `cargo clippy --all-targets -- -D warnings` use its separate target.
The harness is development evidence, not a substitute for the parent application's
registered-command build, locked dependency checks and Android compilation.
Packaging tests: `python -m unittest discover -s scripts/updates -p test_prepare.py`.
Upstream public minisign test vectors verify real signatures; packaging test
fixtures mock only the external verifier and do not create signing identities.

Required before claiming release readiness: parent registration/full gates,
all ten localized dictionaries, real draft-save integration, a build with the
operator-supplied public key, a separately signed real candidate, Hub project
registration/promotion, Windows in-place upgrade + restart with populated vault
and offline pending operations, installer failure/cancellation, tampered-file
refusal, and physical Android same-certificate/higher-versionCode upgrade and
store/browser handoff. No live installer or physical-device upgrade was run
by this scoped implementation.
