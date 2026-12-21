<p align="center">
  <img src="docs/assets/focusnook-readme-header.svg" alt="FocusNook — a quiet always-on-top nook for today's tasks, notes, and reminders." width="100%">
</p>

<p align="center">
  <strong>A calm always-on-top daily planning overlay for tasks, notes, reminders, voice capture, and local-first sync.</strong>
</p>

<p align="center">
  <a href="#status">Status</a> ·
  <a href="#why-focusnook">Why</a> ·
  <a href="#product-scope">Scope</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#development">Development</a> ·
  <a href="#license">License</a>
</p>

---

## Status

FocusNook is maintained in the standalone [ProAnima/FocusNook](https://github.com/ProAnima/FocusNook)
repository. Desktop, Android, the sync server, and their documentation live here;
building or developing the app does not require the ProAnima Studio website repository.

FocusNook is local-first, with a working sync backbone. The first release
(v1) targets Windows desktop and Android together, syncing exclusively
through a self-hosted VDS relay server (see [apps/server](apps/server)) — no
third-party cloud provider ships or is exposed in v1.

The repository is public so the product direction, technical decisions, and
implementation quality can be reviewed early. The code is not open source and
is not licensed for commercial use, redistribution, or independent forks.

Implemented today:

- First-launch sign-in to an existing VDS account on Windows and Android,
  with separate local-account creation and safe recovery on setup failure.
  Existing local entries stay in a password-protected Local data profile;
  signing in opens an isolated vault for the remote account.
- Voluntary text feedback to the developer through ProAnima Hub, plus signed
  update discovery, background Windows downloads and explicit installation.
  Android opens a signed release's browser/store link. Release publication
  and physical upgrade acceptance are tracked in the
  [verification record](docs/releases/2026-11-15-onboarding-feedback-updates.md).
- Shared spacing, controls and theme tokens; eight animated themes pause in
  the background, respect reduced motion and retain a fallback without WebGL.
- Windows desktop overlay shell with Tauri 2: transparent frameless window,
  always-on-top / send-back layer switching, global shortcut with fallback,
  autostart and tray behavior.
- Android companion app built from the same Tauri project: native
  alarm/notification plugin with boot rescheduling, touch-tuned mobile
  layout.
- Per-profile local SQLite vaults, with SQLCipher encryption and
  plaintext-vault migration support on desktop.
- Today, Notes, Reminders, Settings, profile switching, and diagnostics UI,
  shared between desktop and Android.
- Desktop Zen Mode (focus icon beside pin) shows unfinished tasks from today's
  list, including long-running tasks, one at a time. Next cycles through the
  unfinished tasks without changing their status; completed tasks leave the ring.
  The final screen says "All done for today" only when no unfinished tasks remain.
  Zen Mode hides the normal header and fits window height to the task and Next
  button (72–180 px limits), leaving a 4 px gap without unused space underneath,
  with an exit button at the top right. Exiting restores the previous window size;
  compact geometry is not persisted as the normal size. Task titles wrap, and
  task lists and rename dialogs use the same thin scrollbar style as Settings.
  Task actions stay beside the title when both fit; otherwise they move above it.
  Tasks can be renamed from their inline actions
  or details dialog; title changes are persisted and included in VDS sync.
- Audio note capture with encrypted desktop audio blobs.
- Text notes expand inline for reading and editing. Long titles and unbroken text
  wrap within narrow windows; failed saves keep the draft available for retry.
  Deletion supports a pointer hold or Enter/Space from the keyboard.
- Reminder alert window with snooze and acknowledge actions.
- VDS sync server: accounts, device linking, operation-log exchange,
  encrypted attachment sync, last-write-wins conflict resolution, admin
  monitoring console.
- i18n structure covering 10 languages.

Remaining release operations are tracked in
[docs/v1-release-plan.md](docs/v1-release-plan.md): VDS rollout and restore
evidence, permanent Android signing identity, physical-device acceptance, and
store-console submissions. Android SQLite and audio are encrypted at rest with
an Android Keystore-backed key.

Deferred past v1 — code may exist in the tree, but none of it ships:

- Google Drive and Yandex Disk direct-cloud sync adapters.
- Per-user AI assistant on the VDS (real-time voice, mail and messenger
  connectors, approvals before anything is sent, bring-your-own model). It
  replaces the earlier OpenClaw adapter plan; see
  [docs/assistant-architecture.md](docs/assistant-architecture.md) and
  [docs/assistant-roadmap.md](docs/assistant-roadmap.md).
- iOS.

## Why FocusNook

Most productivity tools ask the user to open a whole workspace, manage projects,
sort priorities, and keep a system alive.

FocusNook is intentionally smaller:

- it sits quietly near the edge of the screen;
- it keeps today visible without becoming the work itself;
- it captures a task, note, or reminder in seconds;
- it works locally first;
- it can sync later without making cloud access mandatory;
- it leaves room for future AI/OpenClaw routing and service summaries.

The product is not a project management suite. It is a small, reliable daily
nook for the things that must stay close.

## Product Scope

### Desktop

- Compact always-on-top Windows window.
- Transparent rounded edges and custom chrome.
- Remembered screen position and layer mode.
- Global shortcut for toggling front/back.
- Autostart with the system.
- Tray-first lifecycle: closing the window should hide it, not kill reminders.
- Today list with task states:
  - open;
  - done;
  - deferred;
  - partially done with percentage.
- Notes tab.
- Reminders tab.
- Reminder alert window with sound and snooze actions.

### Android

The Android app is a real companion built from the same Tauri project as
desktop (`apps/desktop/src-tauri/gen/android`), not a separate codebase:

- reminders through native alarms and notifications, including boot-time
  rescheduling — shipped;
- shared domain model and sync engine with the desktop app — shipped;
- touch-tuned mobile layout — shipped;
- audio notes use the same recording path as desktop and encrypted-at-rest
  storage backed by Android Keystore;
- microphone permission scoped to explicit voice actions, and voice-to-text
  capture — not started, deferred past v1.

### Sync

FocusNook v1 syncs exclusively through a self-hosted VDS relay server (see
[apps/server](apps/server)): accounts, device linking, an operation-log
exchange, and encrypted attachment sync.

Sync is still treated as a port internally rather than the center of the
product, so additional adapters can be added later without touching planner
logic. Partial adapter code for Google Drive and Yandex Disk already exists in
the tree, but it is intentionally parked — not wired into the v1 UI, and not
on the release critical path.

Attachment sync is documented separately in
[docs/sync-attachments.md](docs/sync-attachments.md): voice recordings are the first supported
binary payload, with the same contract reserved for future images and small text files.

## Architecture

FocusNook follows a progressive local-first architecture:

```text
UI layer
  React screens, compact widgets, overlay shell, view-models

Application layer
  use cases: create task, update progress, schedule reminder, snooze, sync

Domain layer
  entities, value objects, policies, conflict rules, validation

Infrastructure layer
  SQLite, encrypted vault, OS APIs, Tauri plugins, Android services, sync providers

Server layer
  optional VDS sync relay, auth, device registry, encrypted payload storage
```

The repository has grown past the initial spike; some of this target layout
already exists, some is still aspirational:

```text
apps/
  desktop/        Tauri 2 + React + TypeScript desktop app, including the
                  Android target (apps/desktop/src-tauri/gen/android) — shipped
  server/         self-hosted VDS sync relay — shipped, see apps/server

packages/
  ui/             planned shared UI primitives and design tokens
  i18n/           planned typed dictionaries and locale tests
  contracts/      planned TypeScript/Rust DTO contracts

crates/
  planner-sync/   HLC, timestamps and /v1/* wire types shared by the desktop
                  client and the sync server (ADR 0011)
  planner-core/   planned domain model and use cases (after B3)
```

## Technology

Desktop stack:

- Tauri 2.
- Rust.
- React.
- TypeScript.
- Vite.
- SQLite through Rust.

Mobile stack:

- Tauri 2 Android target, built from the same `apps/desktop` project —
  shipped.
- Native Android/Kotlin plugin for alarms, notifications, and boot
  rescheduling — shipped.
- Native microphone / speech-to-text plugins — not started, deferred past
  v1.

## Repository Layout

```text
.
├── apps/
│   ├── desktop/
│   │   ├── src/              React application
│   │   └── src-tauri/        Tauri/Rust shell (Windows + Android targets)
│   └── server/                VDS sync relay (Rust)
├── plugins/                    custom Tauri plugins (reminder alarms, ...)
├── docs/
│   ├── assets/                README and brand assets
│   ├── code-structure.md      module map and where new code goes
│   ├── debugging.md           run, logs, data locations, troubleshooting
│   ├── agent-roadmap.md       architecture roadmap and multi-agent protocol
│   ├── releases/              release runbooks and evidence templates
│   ├── store-assets/          store icon
│   ├── store-listing/         RuStore / AppGallery listing drafts
│   ├── store-release-checklist.md
│   ├── sync-attachments.md    attachment sync contract
│   └── v1-release-plan.md     first-release checklist
├── scripts/                    check.ps1 (all quality gates), metrics.py (architecture metrics)
├── .github/workflows/ci.yml    CI: frontend, server, desktop Rust
├── AGENTS.md                   AI-agent engineering contract
├── LICENSE                     restrictive source-available license
└── README.md
```

## Development

Requirements:

- Node.js 22.13+ (CI uses 22) and npm.
- Rust toolchain with the `clippy` and `rustfmt` components
  (`rustup component add clippy rustfmt`).
- Tauri platform prerequisites for Windows.
- A full Perl on `PATH` (for example Strawberry Perl) to build the desktop
  crate: SQLCipher is compiled with vendored OpenSSL. The Perl bundled with Git
  for Windows is not sufficient. `apps/server` does not need it.

Install and run the desktop app:

```powershell
cd apps/desktop
npm install
npm run tauri dev
```

Frontend-only preview:

```powershell
cd apps/desktop
npm run dev
```

Production build:

```powershell
cd apps/desktop
npm run build
npm run tauri build
```

On Windows `tauri build` produces only the exe. The installer is ProAnima Setup,
the studio's shared one, built from the `proanima-brand` checkout at a pinned
commit ([ADR 0020](docs/adr/0020-windows-installer-proanima-setup.md)):

```powershell
cd apps/desktop
npx tauri build --no-bundle
node scripts/windows-setup.mjs   # -> target/release/bundle/setup/FocusNook-Setup-<version>.exe
```

## Verification

Before considering a change ready, run everything with one command:

```powershell
scripts/check.ps1            # frontend + desktop Rust + server
scripts/check.ps1 -Only frontend
```

or step by step:

```powershell
cd apps/desktop
npm run lint
npx tsc --noEmit
npm test

cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

When the sync server or the sync contract changes, also run
`cargo clippy --all-targets -- -D warnings` and `cargo test` in `apps/server`. The
same checks run in CI (`.github/workflows/ci.yml`). Size budgets and layer rules
are described in [AGENTS.md](AGENTS.md); the module map is in
[docs/code-structure.md](docs/code-structure.md); logs, data locations and
debugging tips are in [docs/debugging.md](docs/debugging.md).

Native overlay behavior must also be checked manually on Windows:

- transparent frameless window;
- drag region;
- always-on-top toggle;
- global shortcut fallback;
- tray lifecycle;
- autostart;
- multi-monitor positioning.

## Privacy And Security Direction

FocusNook is designed around a few non-negotiables:

- local-first data ownership;
- encrypted profile vaults before production sync;
- encrypted desktop audio note blobs;
- OAuth tokens stored in OS-backed secure storage;
- no raw task/note/reminder content in crash logs;
- no silent telemetry upload;
- AI/OpenClaw adapters behind explicit user consent;
- strict Tauri capabilities per window.

## Roadmap

A detailed, working checklist for the first release lives in
[docs/v1-release-plan.md](docs/v1-release-plan.md). Summary:

### Shipped

- Desktop overlay shell: transparent window, layer toggle, global shortcut,
  tray, autostart, multi-monitor window state.
- Android: native alarm/notification plugin with boot rescheduling,
  touch-tuned mobile layout.
- Profiles, Today/Notes/Reminders on local SQLite, reminder alert window,
  local diagnostics.
- Operation log with HLC ordering and last-write-wins conflict resolution.
- VDS sync server: accounts, device linking, operation exchange, encrypted
  attachment sync, admin monitoring console.
- i18n structure covering 10 languages.

### Required for v1 (first release)

Open items (details and evidence in
[docs/v1-release-plan.md](docs/v1-release-plan.md)):

- Operator/legal inputs, legal review of the privacy policy and terms, and the
  permanent Android upload signing identity with encrypted backups.
- VDS follow-ups after the 2026-07-26 hardened rollout: rotate the bootstrap
  admin token, add an external uptime monitor, set backup retention.
- One recorded end-to-end desktop + Android sync pass against the same live
  VDS server, including the long-running task marker and audio.
- Signed-candidate acceptance on Huawei/HMS and RuStore devices, real store
  screenshots, owner declarations, and moderation approval.

### Deferred past v1

- Google Drive and Yandex Disk direct sync adapters — OAuth and journal code
  exist in the tree but are parked, not wired into the shipped UI.
- Per-user AI assistant (v2 track): voice, connectors, approvals,
  bring-your-own model — [docs/assistant-roadmap.md](docs/assistant-roadmap.md).
  Universal quick capture.
- iOS.
- `planner-core` / `planner-storage` crate extraction (`planner-sync` exists).

## Contributing

Public issues and focused pull requests are welcome at the discretion of
ProAnima Studio.

By submitting a contribution, you agree that ProAnima Studio may use, modify,
publish, distribute, and commercialize that contribution under the terms
described in the license.

Please read [AGENTS.md](AGENTS.md) before making code changes. It defines the
engineering constraints for this repository.

## License

This repository is public but **not open source**.

FocusNook is distributed under the
[FocusNook Source-Available License 1.0](LICENSE).

You may view and privately evaluate the code. You may not use it commercially,
redistribute it, publish independent forks, or create derivative products
without prior written permission from ProAnima Studio.
