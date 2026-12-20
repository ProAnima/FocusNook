<# Fully prepare/verify local signed assets for review. No publishing or deployment. #>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$WindowsInstaller,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$AndroidApk,
    [string]$AndroidStoreUrl,
    [string]$AndroidExpectedCertificateSha256,
    [int]$PreviousAndroidVersionCode,
    [ValidateSet("x86_64", "aarch64")][string]$Arch = "x86_64",
    [ValidateRange(1, 90)][int]$ValidDays = 30,
    [string]$Minisign = "minisign"
)
$ErrorActionPreference = "Stop"
if (-not $env:TAURI_SIGNING_PRIVATE_KEY -and -not $env:TAURI_SIGNING_PRIVATE_KEY_PATH) { throw "Set the existing FocusNook signing identity in the Tauri environment." }
$null = Get-Command $Minisign -ErrorAction Stop
$desktop = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../.."))
$version = (Get-Content -LiteralPath (Join-Path $desktop "package.json") -Raw -Encoding utf8 | ConvertFrom-Json).version
$installer = (Resolve-Path -LiteralPath $WindowsInstaller).Path
$productVersion = (Get-Item -LiteralPath $installer).VersionInfo.ProductVersion
if ($productVersion -ne $version) { throw "Installer ProductVersion must match the release version." }
$output = [IO.Path]::GetFullPath($OutputDirectory)
if ($AndroidApk) {
    if ($AndroidExpectedCertificateSha256 -notmatch '^[A-Fa-f0-9]{64}$' -or $PreviousAndroidVersionCode -lt 1) {
        throw "Supply permanent Android certificate SHA256 and previous distributed versionCode."
    }
    $AndroidApk = (Resolve-Path -LiteralPath $AndroidApk).Path
    & (Join-Path $desktop "scripts/android-verify-artifact.ps1") -Artifact $AndroidApk
    $buildTools = Get-ChildItem (Join-Path $env:ANDROID_HOME "build-tools") -Directory | Sort-Object Name -Descending | Select-Object -First 1
    $certificate = (& (Join-Path $buildTools.FullName "apksigner.bat") verify --print-certs $AndroidApk) -join "`n"
    if ($LASTEXITCODE -ne 0 -or $certificate -notmatch '(?m)^Signer #1 certificate SHA-256 digest: ([A-Fa-f0-9]+)\r?$') { throw "Cannot verify APK certificate." }
    if ($Matches[1] -ne $AndroidExpectedCertificateSha256) { throw "APK is not signed by the permanent FocusNook certificate." }
    $code = & apkanalyzer manifest version-code $AndroidApk
    if ($LASTEXITCODE -ne 0 -or [int]$code -le $PreviousAndroidVersionCode) { throw "Android versionCode must increase." }
    $name = & apkanalyzer manifest version-name $AndroidApk
    if ($LASTEXITCODE -ne 0 -or $name.Trim() -ne $version) { throw "APK versionName must match the release." }
}
$arguments = @((Join-Path $PSScriptRoot "prepare.py"), "payload", "--version", $version, "--windows", $installer, "--arch", $Arch, "--valid-days", $ValidDays, "--output", $output)
if ($AndroidApk) { $arguments += @("--android", $AndroidApk) }
if ($AndroidStoreUrl) { $arguments += @("--store-url", $AndroidStoreUrl) }
& python @arguments
if ($LASTEXITCODE -ne 0) { throw "Payload preparation failed." }
Push-Location $desktop
try {
    foreach ($file in (Get-ChildItem -LiteralPath $output -File | Where-Object { $_.Extension -in @(".exe", ".apk") -or $_.Name -eq "focusnook-update.json" })) {
        & npx tauri signer sign $file.FullName
        if ($LASTEXITCODE -ne 0) { throw "Candidate signing failed." }
    }
} finally { Pop-Location }
& python (Join-Path $PSScriptRoot "prepare.py") assemble --output $output --minisign $Minisign --public-key-file (Join-Path $desktop "src-tauri/updates.pub")
if ($LASTEXITCODE -ne 0) { throw "Candidate signature verification failed." }
