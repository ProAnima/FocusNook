# Hub provisioning and future releases

Operator instructions. The parent provisioned the `focusnook` project on
2026-11-15: updates/feedback enabled, analytics disabled, developer recipient
`info@proanima.net`. Discovery returns 204; no release/tag/assets were published
or promoted. One explicitly approved test mail received SMTP acceptance (202);
inbox confirmation is pending. Other projects were preserved.
Do not publish an unverified release to make a check pass.

## Provision discovery without releasing anything

Read-only inspection found deployed image `pas-hub:fe23743` in container
`pas-hub-hub-1`. Its executable is `/usr/local/bin/pas-hub`, data is `/data`.
Local read-only reference `D:/Repositories/ProAnimaStudio/pas-Hub` is the same
revision. The deployed `pas-hub project add --help` was checked.

Check first:

```powershell
curl.exe -sS -o NUL -w '%{http_code}' https://hub.proanima.net/v1/focusnook/update/windows/x86_64/0.1.16
```

404 means the project is absent. If it already exists, preserve its feedback,
mail, privacy and other settings; the feedback work may have provisioned it.
Only if absent, the operator can run:

```powershell
ssh root@31.56.180.73 'docker exec pas-hub-hub-1 pas-hub project add focusnook --name FocusNook --data-dir /data'
```

This uses the supported CLI, creates stable/beta channels with no selected
version, and omits `--repo` intentionally. No GitHub releases are imported, no
asset is published, no service restart or FocusNook server deployment is needed.
The schema defaults enable updates and analytics; feedback defaults off. Adjust
analytics/feedback through the authenticated settings UI according to the
parent's decisions, preserving the feedback agent's configuration.

Console alternative: open `https://hub.proanima.net/projects/new`, create id
`focusnook`, name `FocusNook`, leave GitHub repository empty. This requires an
existing authorized admin session; no new account or credential is necessary.

In `https://hub.proanima.net/p/focusnook/releases`, keep stable and beta on the
empty version option. Their pause controls may also be enabled for safety.
Repeat the discovery request above and the Android equivalent:

```powershell
curl.exe -sS -o NUL -w '%{http_code}' https://hub.proanima.net/v1/focusnook/update/android/universal/0.1.16
```

Both should return 204 without a body. This establishes **configured discovery,
no published update**, not proof of successful installation. The client also
needs the parent's canonical `src-tauri/updates.pub` and registered commands.
No fake "latest version" asset or fabricated signature should be uploaded.

## Local upload availability

This deployed Hub version has **no local artifact storage/upload/import** API,
console action or CLI. `releases.rs::GitHub` imports published GitHub release
assets; `/v1/{project}/download/{version}/{file}` returns a redirect to GitHub.
`src/main.rs` exposes serve/user/project/licence/backup/healthcheck, and the
console routes expose GitHub sync and channel promotion, not release uploads.
An arbitrary file copied into `/data` will not become a downloadable release.

Do not directly fabricate Hub DB release rows or repurpose feedback screenshot
uploads as release hosting. If GitHub publication is unacceptable, local release
hosting requires a separate reviewed Hub feature/deployment; it is outside this
scoped client update change. No such deployment is needed to provision 204 now.

## Future signed candidate workflow

1. Parent aligns all version files and Android versionCode, integrates the draft
   guard, and completes full application gates. Keep the permanent Android
   certificate, existing app id and per-user Windows install (ProAnima Setup,
   ADR 0020).
2. Load the protected **FocusNook** signing identity/password into the Tauri
   signing environment on the release host. Never commit them or print their
   values. The tracked `updates.pub` supplies the public key reproducibly.
3. From `apps/desktop`, run `./scripts/updates/build-windows.ps1`. Build the
   Android release through the existing release build procedure, with compiled
   `FOCUSNOOK_ANDROID_UPDATE_MODE` set appropriately. Do not use a debug APK.
4. Prepare a fresh candidate directory outside source files:

   ```powershell
   ./scripts/updates/new-candidate.ps1 -WindowsInstaller <actual-exe> -OutputDirectory <fresh-directory>
   ```

   To include direct Android distribution, add `-AndroidApk <actual-release-apk>
   -AndroidExpectedCertificateSha256 <permanent-public-cert-sha256>
   -PreviousAndroidVersionCode <last-distributed-code>`. Add
   `-AndroidStoreUrl <actual-listing>` for the separate store target. The script
   signs actual packages/payload and requires minisign verification before
   producing the Hub-compatible `latest.json`. It does not contact GitHub/Hub.
5. Inspect all candidate assets and run the update-data-safety gates on real
   Windows and Android installations. This includes populated encrypted vault,
   pending offline operations, cancellation/failure, draft refusal, actual
   restart, same-certificate in-place Android update and retained app data.
   A 204 check or successful compilation does not replace these gates.
6. After verified commit/tag, an operator may create a **draft** GitHub release
   in `ProAnima/FocusNook` and attach only the candidate's public distribution
   files: EXE/APK, their `.sig`, `focusnook-update.json`, its `.sig`, and
   `latest.json`. Do not use overwrite/clobber on an existing version and never
   upload private signing files. GitHub draft assets are not ingested by Hub.
   Creating/uploading a draft is still an external effect owned by the parent;
   these scripts intentionally do not do it.
7. **Separate operator publication decision:** publish the verified draft only
   after release evidence is approved. In Hub Settings set repository to
   `ProAnima/FocusNook`. If private, the Hub's existing GitHub credential needs
   Contents:read for this repository; change access through the normal operator
   flow without copying a token to clients or this repo.
8. In `/p/focusnook/releases`, use **Read from GitHub** (authenticated POST
   `/p/focusnook/sync`, with the UI's CSRF handling). Confirm the version has
   a usable manifest. Merely importing a published release does not select it.
9. **Separate operator promotion decision:** select the verified version in
   stable, rollout 100%, unpause and save (POST
   `/p/focusnook/channels/stable`). FocusNook sends no install id, so Hub's
   existing decision code offers it only at 100%; partial rollout means 204.
10. Check an older version gets 200 with an intact `focusnook.payload` and
    `focusnook.signature`; the released/equal/newer version gets 204. Verify
    the immutable download endpoint, signature/hash and actual update on a
    retained-data installation. Pausing stable returns 204 to stop new offers.

Candidates expire after 30 days by default (maximum 90). Renew signed metadata
and refresh Hub's manifest cache before expiry without replacing package bytes
under the same version. An already downloaded installer is rechecked for expiry
and integrity before launch. Hub pause stops discovery; it cannot revoke bytes
already verified and downloaded by an offline client. Signature-key rotation
and immediate online revocation require a separate protocol design.
