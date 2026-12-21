<#
.SYNOPSIS
  Lists, and with -Apply removes, FocusNook keyring entries that old `cargo test`
  runs left in Windows Credential Manager.

.DESCRIPTION
  Before tests were routed through the in-memory store in
  apps/desktop/src-tauri/src/os_keyring.rs, every `cargo test` wrote entries such as
    google_drive-sync-tokens-test-<uuid>.com.proanima.focusnook.sync
    yandex_disk-sync-tokens-test-<uuid>.com.proanima.focusnook.sync
    vds_server-server-sync-test-<uuid>.com.proanima.focusnook.server-sync
    db-test-audio-key-<uuid>.com.proanima.focusnook
  into the developer's real Credential Manager.

  Only generic credentials of the FocusNook services (com.proanima.focusnook and
  com.proanima.focusnook.<name>) whose name contains "-test-" are touched. Real
  entries (vault-key, vault-key-<profile>, vds_server-<profile>) never contain
  "-test-" and are always kept.

  Run by hand only; nothing in the build or CI calls it. Without -Apply it only
  prints what it would remove.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/remove-test-keyring-entries.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/remove-test-keyring-entries.ps1 -Apply
#>
param(
    [switch]$Apply
)

$ErrorActionPreference = 'Stop'

$pattern = '^(?<name>[^\s]*-test-[^\s]*\.com\.proanima\.focusnook(\.[a-z-]+)?)$'

$targets = @(
    cmdkey /list |
        ForEach-Object { if ($_ -match '^\s*Target:\s*(.+?)\s*$') { $Matches[1] } } |
        ForEach-Object { $_ -replace '^LegacyGeneric:target=', '' } |
        Where-Object { $_ -match $pattern }
)

$realCount = @(
    cmdkey /list |
        Where-Object { $_ -match 'com\.proanima\.focusnook' -and $_ -notmatch '-test-' }
).Count

if ($targets.Count -eq 0) {
    Write-Output "No FocusNook test entries found ($realCount other FocusNook entries kept)."
    exit 0
}

$targets | ForEach-Object { Write-Output "  $_" }

if (-not $Apply) {
    Write-Output "$($targets.Count) test entries would be removed; $realCount other FocusNook entries kept."
    Write-Output 'Run again with -Apply to remove them.'
    exit 0
}

$failed = 0
foreach ($target in $targets) {
    cmdkey "/delete:$target" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        $failed++
        Write-Warning "Could not remove $target"
    }
}

Write-Output "Removed $($targets.Count - $failed) of $($targets.Count) test entries; $realCount other FocusNook entries kept."
if ($failed -gt 0) { exit 1 }
