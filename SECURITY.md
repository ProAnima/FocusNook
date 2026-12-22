# Security policy

## Supported versions

Only the latest release of FocusNook gets security fixes. The version is in Settings, About; the app offers the next one by itself.

## Reporting a vulnerability

Report it privately. Do not open a public issue, a pull request or a discussion about it.

- Write to **info@proanima.net** with "FocusNook security" in the subject, or
- use [Report a vulnerability](https://github.com/ProAnima/FocusNook/security/advisories/new) on the Security tab of this repository, if GitHub offers it.

Include:

- the version and the system: Settings, About, Copy details gives both;
- what an attacker can do and what they need for it: another program on the same computer, a position on the network, an account on the same sync server;
- the steps to reproduce it, or a proof of concept.

Do not send your notes, your vault file or a password. If the issue cannot be shown without them, say so and we will agree on how to pass them.

## What is in scope

- The desktop and Android apps: the encrypted vaults and profiles, the commands between the window and the system side, the sign-in.
- The sync server in `apps/server` and what the apps exchange with it.
- Updates: the update check through ProAnima Hub, its manifest, and the signature check before an update is installed.
- The Windows installer, `FocusNook-Setup-<version>.exe`.
- Feedback: what the form sends.

## What happens next

ProAnima Studio confirms the report within a few working days, checks it and tells you what it found. A confirmed vulnerability is fixed in a new version, and the release notes say what people need to do. Please keep the details private until that version is out. We credit you in the release notes unless you prefer otherwise.
