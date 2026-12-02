# Notes and live VDS verification — 2026-11-15

Repository baseline: `99d281e` (`origin/main` fetched on this date).
The working tree also contained owner edits to `AGENTS.md` and `README.md`;
those edits were preserved. The changes below are local and are not a published
Windows/Android release.

## Live relay

Checked `https://focus.proanima.net` over HTTPS, with VDS access through the
operator's existing SSH key. No credentials or user content are included here.
The server and PostgreSQL containers were healthy; nginx was active.
`/healthz` and `/readyz` returned HTTP 200 with `{"ok":true}`.

The repository smoke test passed with `FOCUSNOOK_EXPECT_LEGAL=1`: health,
readiness, unauthenticated admin/events rejection, public legal pages and
HTTP-to-HTTPS redirect. Public registration/legal pages are enabled on this VDS.

An isolated API check used two temporary accounts and three temporary devices:

- Device A created a note operation; B received its opaque payload unchanged.
- B updated it; A received the update. A deleted it; B received the deletion.
- Reconnecting from an old cursor returned both missed update and deletion.
- Replaying from an empty cursor returned the full history, including the
  requesting device's own operations.
- An exact retry returned a duplicate acknowledgement; reusing an operation id
  with different content returned HTTP 409.
- Long-poll woke on the next write (326 ms including a deliberate 300 ms pause).
- A 4 KiB opaque blob survived upload, duplicate upload and cross-device download.
- A different account could read neither these operations nor the blob;
  a spoofed device id returned HTTP 403.

All synthetic accounts, devices, operations and blobs were removed in cleanup.
Original aggregate counters before and after matched: 7 users, 20 devices,
224 operations, 8 blobs. No existing account was changed.

Existing operations had their latest creation timestamp at
`2026-07-31T10:17:16.362694Z`, with zero writes during the preceding 24 hours.
The running relay accepted the test traffic, but these facts do not prove that
the owner's installed clients are connected or current. No server restart or
deployment was needed for this check.

During the subsequent owner-assisted check, the owner reported creating an
item on Android. By 2026-11-15T16:20:47Z the relay contained 227 operations:
one new task creation and two task updates from one device. Two authenticated
device sessions belonged to the same account, but the owner clarified that
Windows was still at local account setup. Session activity alone is therefore
not evidence of successful desktop sign-in or two-way note synchronization.
The owner chose to complete the Windows sign-in and two-device note check later.
Launching the new local binary was forwarded to the already running installed
client by single-instance handling; the new build has therefore not been
validated in a native session. Exit the installed client from its tray menu
before launching the new verification binary.

## Client changes

- Long note titles and unbroken body text wrap within a narrow card.
- Text notes have explicit expand/collapse controls and an inline editor.
- Saving waits for the command result; a failed save retains the draft for retry.
- Failed mutations roll back the affected note rather than replacing the whole
  list and losing concurrent changes to other notes.
- Same-device recovery applies unseen operations; journal identity and HLC
  ordering still reject duplicates and stale writes.
- Restored reminders reconcile alarms against current database state; a stale
  delete cannot cancel a newer scheduled reminder. Restored audio notes enter
  the existing independent download queue.
- Regression coverage exercises note creation, editing, moving, deletion,
  reconnect, encrypted payload round-trips, same-device recovery and stale replay.

## Validation and limits

Server: `cargo fmt --check`, Clippy with `-D warnings`, and all 24 tests passed.
Frontend: clean ESLint, TypeScript, all 172 tests in 35 files and production
build passed. Desktop: `cargo fmt --check`, Clippy with `-D warnings` and all
148 tests passed, including 11 new sync regression tests.

The Tauri debug build with embedded frontend assets passed
(`npm run tauri build -- --debug --no-bundle`). This is a local verification
binary, not a signed production/store release.

Browser preview used the real note components and command stubs with disposable
fixtures on Vite port 1420. Desktop widths 280/380 px and mobile viewport 390 px
were checked. Long titles expand fully, unbroken text wraps without horizontal
overflow, toolbar/content bounds do not overlap, keyboard append/save/collapse
and deletion work. An injected command failure retained the editor draft and
displayed an error; retry saved it successfully. The temporary fixture page
was removed afterward. This visual check does not validate native Tauri IPC.

Known recovery limit: operations already incorrectly marked as applied by an
older client are not automatically repaired in an existing journal. The fix
prevents future skipping and is tested against full and partial restoration;
no user vault or journal was cleared during verification.

Two-way note synchronization through the owner's real desktop/phone sessions,
audio playback on those devices and native window behavior remain unverified
by this pass. The release blocker for physical two-device acceptance is
intentionally still open.

## Android build follow-up

Built the current changes as version **0.1.16**, `versionCode=1016`, increasing
the previous local APK's code of 1015. Package, npm lockfile, Cargo package and
lockfile, and Tauri metadata use the same version. The existing Windows
verification binary described above was built before this version bump.

From `apps/desktop`, the successful build command was:

```powershell
$env:JAVA_TOOL_OPTIONS = "$env:JAVA_TOOL_OPTIONS -Djava.io.tmpdir=D:/Android/focusnook-build-tmp -Djdk.net.unixdomain.tmpdir=D:/Android/focusnook-build-tmp".Trim()
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/android-build-windows.ps1 -Configuration Debug -Format apk
```

The ASCII temporary directory was created beforehand. These process-local Java
options resolved a Gradle daemon startup failure (`Unable to establish loopback
connection`, Unix-domain socket `Invalid argument: connect`); no global Java or
network settings were changed. TypeScript, production frontend assets, both Rust
Android targets and Gradle APK packaging completed.

Artifact: `apps/desktop/src-tauri/gen/android/app/build/outputs/apk/universal/debug/FocusNook-0.1.16-debug.apk`.
Size: 75,448,596 bytes. SHA-256:
`db63798330fe3fdeeb5729e255feaf8d3a56099abf1e3c1689ef99965b290d7e`.

`scripts/android-verify-artifact.ps1 -AllowDebuggable` passed against the original
`app-universal-debug.apk`; the named delivery copy has the same SHA-256:

- Application id `com.proanima.focusnook`, minimum SDK 24, target SDK 36.
- ARM64 (`arm64-v8a`) and ARMv7 (`armeabi-v7a`) native libraries are present.
- APK v2 signature verifies; certificate SHA-256 is
  `ad00dece55f48ed0715807bcbcbb492b6fc75c8f4dabd63d97f77bfce1a89171`,
  matching the previous local 0.1.15 debug APK.
- Android system backup is disabled; prohibited broad permissions and parked
  Google Auth packages are absent.

This is a debuggable test APK, not a store candidate signed with a permanent
release key. No physical phone was connected, so installation, local-data
preservation and two-device synchronization have not been accepted on hardware.
Install as an update over the matching debug-signed client; do not uninstall or
clear app storage as part of this check.

## Owner-requested server account reset

At the owner's explicit request, all FocusNook server users were deleted on
2026-11-15. The relay container was stopped during the transaction to prevent
concurrent writes, then restarted. `DELETE FROM users` removed 7 users and
cascaded to all account credentials, devices, tokens, operations, blobs, traffic
counters and privacy consents. Before deletion there were 20 devices, 227
operations and 8 blobs; all eight user-data tables were empty after commit.

At `2026-11-15T16:35:00Z`, public `/healthz` and `/readyz` returned HTTP 200,
the authenticated admin stats reported zero users/devices/operations/blobs,
and both FocusNook containers were running and healthy. No client-local data
was changed. The service is ready for new account registration.
