[CmdletBinding()]
param(
    [string]$DwcTag = "v3.7.0"
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$upstreamRoot = Join-Path $repoRoot ".upstream\DuetWebControl-3.7.0"

if (-not (Test-Path -LiteralPath $upstreamRoot)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $upstreamRoot) | Out-Null
    git clone --depth 1 --branch $DwcTag https://github.com/Duet3D/DuetWebControl.git $upstreamRoot
} elseif (-not (Test-Path -LiteralPath (Join-Path $upstreamRoot ".git"))) {
    throw "The upstream path exists but is not a Git checkout: $upstreamRoot"
}

Push-Location $upstreamRoot
try {
    $actualTag = git describe --tags --exact-match 2>$null
    if ($LASTEXITCODE -ne 0 -or $actualTag -ne $DwcTag) {
        throw "Expected DWC $DwcTag at $upstreamRoot, found '$actualTag'. Remove or relocate that checkout, then run setup again."
    }

    if (Get-Command npm -ErrorAction SilentlyContinue) {
        npm ci
    } elseif (Test-Path -LiteralPath (Join-Path $repoRoot ".upstream\build-tools\node_modules\npm\bin\npm-cli.js")) {
        node (Join-Path $repoRoot ".upstream\build-tools\node_modules\npm\bin\npm-cli.js") ci
    } else {
        throw "Install Node.js with npm to reproduce DWC's package-lock.json; a range-based pnpm install is not release-lock validation."
    }
    if ($LASTEXITCODE -ne 0) { throw "DWC dependency installation failed (exit $LASTEXITCODE)." }
}
finally {
    Pop-Location
}

Write-Host "DWC development environment is ready at $upstreamRoot"
