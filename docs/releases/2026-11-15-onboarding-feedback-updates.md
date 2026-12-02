# 0.1.19 sync recovery, onboarding, feedback, themes and updates

This record distinguishes local implementation/build evidence from production
publication and physical-device acceptance. Earlier note/sync and VDS account
reset evidence remains in `2026-11-15-sync-notes-verification.md`.

## Implemented behavior

- The first Windows/Android launch offers existing-account sign-in above the
  creation form. Login uses only the VDS login endpoint. It stores credentials
  before committing/unlocking the local profile and verifies a shared binding
  before sync can use them. Failed writes, stale setup and interrupted cleanup
  are tested. Existing server passwords shorter than the new-account minimum
  remain usable. The 0.1.17 native attempt exposed a blocked populated legacy vault. In
  0.1.18, successful authentication opens a fresh vault/device/key for the
  remote account and archives the original as `localOnly`, protected with
  the same authenticated password. Original notes/outbox/audio/keychain
  identity are preserved. After signing out, the account chooser exposes
  Local data; it cannot
  connect, poll, upload, delete a remote account or recover missing audio
  from the network. Global legacy audio is migrated only to its original
  profile. The registry is atomically replaced before the runtime swap.
- UUID-scoped import journals permit cleanup of known failed/uncommitted vaults,
  credentials and desktop keychain keys. Interrupted commit attempts with
  ambiguous registry state are preserved for operator recovery, never deleted
  automatically. Android's secure-storage plugin lacks alias deletion, so an
  unused AES wrapping alias may remain after its encrypted key file/vault are
  removed. No original profile, key or attachment is reclaimed by this cleanup.
- Account startup read errors show retry instead of a fictitious preview
  profile. Small desktop windows scroll from the top without clipping the login
  choice; fields and primary controls have 44px minimum targets.
- Shared spacing/radius/control/font/focus/surface tokens are used by new forms
  and polished controls. Live-theme captions and accents have brighter palettes;
  the background is quieter. WebGL renders at most 30fps/1,048,576 pixels with
  bounded elapsed time and phase; hidden/reduced-motion states pause, context
  loss falls back to CSS and resources are disposed. Physical GPU power/idle
  RAM acceptance is still pending.
- Feedback submits only explicitly entered text (1–4000 Unicode characters)
  and optional reply address to `https://hub.proanima.net/v1/focusnook/feedback`.
  Hub's configured recipient is `info@proanima.net`. There are no attachments,
  automatic account email, notes, tasks or diagnostics. Validation, 60s local
  cooldown, server rate limits, bounded requests and no automatic resend limit
  abuse/duplicates. Failure retains the draft in the open form; closing settings
  discards that memory-only draft. SMTP acceptance is not inbox confirmation.
- Update discovery sends only version/platform to Hub, without account tokens
  or install identifiers. The tracked public key authenticates an expiring
  manifest containing package version/origin/length/SHA-256. Windows streams a
  verified installer into its own cache and rechecks it before per-user NSIS
  launch. Automatic discovery/download never exits the app. Explicit install
  refuses unsaved forms, recording/encoding or pending mutations; input is
  frozen during the final IPC gap. Android uses an explicit browser/store
  handoff and adds no package-install permission.

## Local verification

`scripts/check.ps1 -Build` passed all frontend, desktop Rust and server gates:
262 frontend tests, 198 Rust desktop tests, 24 server tests. Packaging has five
additional passing tests. ESLint/TypeScript/rustfmt/Clippy and production Vite
build passed. Existing App layout snapshots were preserved; fixtures now supply
the new update dependency. Final artifact checks/builds are recorded below as completed.

Browser preview covers desktop 388x517/280x500 and mobile 390x844 account flows,
theme animation, account menu surfaces and new settings forms. Browser preview
does not establish native window behavior, real SMTP delivery or Android QA.

## Operations and release acceptance

- Dedicated Hub project `focusnook` was created using its supported CLI.
  Windows and Android discovery return 204. No release/tag/artifact was
  published or promoted; other projects and the sync-server service are intact.
- A separate FocusNook updater identity was created outside the repository in
  a directory restricted to the current Windows user and SYSTEM. Only the
  public key is tracked. No Sketchover signing key was reused. Operator backup
  of this identity remains necessary for future releases.
- Feedback was enabled with the same sealed SMTP configuration as the
  existing developer-mail project; analytics remains disabled. Exactly one
  approved test message was accepted by Hub/SMTP with HTTP 202 over verified
  TLS. An earlier local TLS certificate failure happened before HTTP/SMTP;
  verification was never bypassed. Inbox arrival has not been confirmed.
- 0.1.17 Windows NSIS and universal ARM debug APK were built and verified.
  The signed per-user installer performed an actual in-place update from
  installed 0.1.15, restarted the app and preserved its local registry/vault.
  The new native login choice was observed. The user's login then exposed
  the legacy-data block, addressed by 0.1.18 as described above.
- Final 0.1.18 Windows installer: `FocusNook_0.1.18_x64-setup.exe`,
  5,566,008 bytes, SHA-256
  `d9214cd6f9b8ebc211d14dec6eab8f179ef125a7b2de1099fec5eee71a7f9d0f`.
  `D:/FocusNook-Releases/0.1.18-candidate` contains the actual installer, signed
  payload/envelope and detached signatures, verified using the canonical public
  key. Nothing was published. Native per-user update `/P /UPDATE /R` from
  0.1.17 completed, the installed ProductVersion is 0.1.18, and its new login
  form was opened. The original encrypted vault's SHA-256 still exactly matches
  the protected pre-update backup. The owner subsequently confirmed successful
  Windows login. Cross-device data arrival then failed on both platforms;
  investigation found the nullable pull-cursor defect recorded below.
- Final Android debug APK: `FocusNook-0.1.18-debug.apk`, 77,361,852 bytes,
  SHA-256 `ade29c9cbe78cb724d3c2b78c1e61cc3e3b6e69271742de671301d910df63d91`.
  Artifact verifier passed: `com.proanima.focusnook`, version 0.1.18/code 1018,
  SDK 24–36, ARM64 + ARMv7 libraries, backup disabled and no broad storage,
  all-package query or package-install permissions. APK v2 signature verified;
  debug certificate remains
  `ad00dece55f48ed0715807bcbcbb492b6fc75c8f4dabd63d97f77bfce1a89171`,
  matching 0.1.16/0.1.17. Physical upgrade is not established. Generated
  Wry/Kotlin APIs and Java 8/Gradle deprecations remain build warnings; Rust
  Android compilation completed without warnings. This is not a store release.
- Final VDS checks: `/healthz` and `/readyz` return 200; Windows 0.1.18 Hub
  discovery returns 204. Existing production accounts were not deleted again.
- Windows automatic discovery/download/install with a published future offer
  and offline outbox, physical Android upgrade under the same certificate, store-mode handoff and
  owner two-device sync remain open; follow `update-data-safety.md`.

## Data processing and legal review

Feedback is a new voluntary transfer of its typed message/reply address to the
developer mailbox through ProAnima Hub and its SMTP provider. Mailbox retention
is independent of sync-account deletion. Hub also processes ordinary request
network metadata and rate/outcome counters. Existing upstream SMTP error
logging requires review before promising that message/address data can never
appear in infrastructure logs. The client never logs their contents.

Update discovery exposes version/OS/architecture and ordinary network metadata
to Hub; asset redirects can also reach GitHub's release infrastructure. No
analytics SDK, note content or account identifier is added. The consent text in
the feedback form identifies its destination before submission. These processing
changes require operator/legal review of published privacy/store declarations;
the existing sync consent policy version is not silently changed by this client
feature, and legal approval is not claimed.

## Follow-up: sync after an empty account (0.1.19)

The owner confirmed Windows login on 2026-11-15, then reported sync failures
on both Windows and Android under the same email. The live account had both
devices connected but no stored operations; the Windows journal had a newly
created operation. After an empty first exchange the client persisted SQL NULL
in `sync_pull_state.last_pulled_hlc`, then read that row as a required String.
A legitimate empty cursor caused InvalidColumnType before the next request.

The fix reads a nullable value and flattens the optional row/value. Existing
NULL rows recover without deleting cursors, accounts, journals or local data.
Both new regression tests reproduced the NULL error before the fix and pass
after it: missing/NULL/populated cursor round-trip, and initial empty exchange
followed by a new local operation in the next cycle. Rebuilt artifacts and
real-server acceptance are recorded below.

Final 0.1.19 gates pass: 262 frontend tests, 201 desktop Rust tests and
24 server tests; lint/types/production frontend build, rustfmt and Clippy
with warnings denied pass. A Windows credential-store-dependent archive test
failed once in the full run and passed in isolation. It now uses an injected
unreadable-credential loader to assert that archives never call it, while a
normal profile preserves the read error. Existing native keyring integration
coverage remains. Production status behavior is unchanged.

- Windows 0.1.19 installer: `FocusNook_0.1.19_x64-setup.exe`, 5,579,959 bytes,
  SHA-256 `689f4e7446abd5c1efdc2f09bba797efec8e5a986f783130c23b7069a81113a0`.
  The local candidate and signatures were verified with the canonical public
  key in `D:/FocusNook-Releases/0.1.19-candidate`; no offer was published.
  Native `/P /UPDATE /R` updated the existing installation from 0.1.18;
  installed ProductVersion/FileVersion are 0.1.19. A protected pre-update
  backup was retained outside the repository.
- Real Windows/VDS acceptance: startup automatically delivered the owner's
  previously pending journal operation. PostgreSQL showed that account's
  stored-operation count change from zero to one at
  `2026-11-15T18:08:18.392104Z`. A subsequent native Sync Now cycle completed,
  re-enabled its controls and displayed no error. Operation counts were read
  without inspecting encrypted payloads or note content. Both public health
  probes return 200. Existing accounts were preserved.
- Android 0.1.19/code 1019: universal debug APK
  `FocusNook-0.1.19-debug.apk`, 77,362,800 bytes,
  SHA-256 `3359243dcf1425483ad12db1f6d7cdcd5904045e581f1f245bebf58612bbba13`.
  Artifact verification passed: `com.proanima.focusnook`, SDK 24–36,
  ARM64 + ARMv7 native libraries, backup disabled and no broad storage,
  all-package query or package-install permissions. APK v2 signature verified;
  certificate SHA-256 remains
  `ad00dece55f48ed0715807bcbcbb492b6fc75c8f4dabd63d97f77bfce1a89171`.
  The owner was given the APK for an in-place upgrade without uninstalling
  or clearing data. Physical Android upgrade and two-device data arrival
  remain pending owner confirmation; Windows upload alone does not close
  the cross-device release blocker.
