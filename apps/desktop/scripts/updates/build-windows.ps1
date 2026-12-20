<# Build a local per-user ProAnima Setup candidate (scripts/windows-setup.mjs); never generate keys, upload or promote. #>
[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
$desktop = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../.."))
$publicKey = $env:FOCUSNOOK_UPDATE_PUBLIC_KEY
if ([string]::IsNullOrWhiteSpace($publicKey)) {
    $publicKey = Get-Content -LiteralPath (Join-Path $desktop "src-tauri/updates.pub") -Raw -Encoding utf8
}
if (-not $publicKey.Trim()) { throw "Configure the independent FocusNook public key in src-tauri/updates.pub or FOCUSNOOK_UPDATE_PUBLIC_KEY." }
if (-not $env:TAURI_SIGNING_PRIVATE_KEY -and -not $env:TAURI_SIGNING_PRIVATE_KEY_PATH) {
    throw "Provide the existing FocusNook signing identity through Tauri signing environment variables."
}
Push-Location $desktop
try {
    $package = Get-Content -LiteralPath "package.json" -Raw -Encoding utf8 | ConvertFrom-Json
    $tauri = Get-Content -LiteralPath "src-tauri/tauri.conf.json" -Raw -Encoding utf8 | ConvertFrom-Json
    $cargo = Get-Content -LiteralPath "src-tauri/Cargo.toml" -Raw -Encoding utf8
    if ($tauri.version -ne $package.version -or $cargo -notmatch ('(?m)^version = "' + [regex]::Escape($package.version) + '"\r?$')) {
        throw "Parent must align package, Tauri and Cargo versions before building."
    }
    # The app only: the installer is ProAnima Setup, the studio's shared one (ADR 0020).
    & npx tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "Windows candidate build failed." }
    & node scripts/windows-setup.mjs
    if ($LASTEXITCODE -ne 0) { throw "Packing the installer failed." }
} finally { Pop-Location }
