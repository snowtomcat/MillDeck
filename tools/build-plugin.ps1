[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
node (Join-Path $PSScriptRoot "prepare-cnc-viewer.mjs")
if ($LASTEXITCODE -ne 0) { throw "CNC viewer generation failed" }
$repoRoot = Split-Path -Parent $PSScriptRoot
$upstreamRoot = Join-Path $repoRoot ".upstream\DuetWebControl-3.7.0"
$pluginRoot = Join-Path $repoRoot "plugin"
$buildScript = Join-Path $upstreamRoot "scripts\build-plugin-pkg.js"

if (-not (Test-Path -LiteralPath $buildScript)) {
    throw "DWC build environment is missing. Run .\tools\setup-dwc.ps1 first."
}
$actualTag = git -C $upstreamRoot describe --tags --exact-match 2>$null
if ($LASTEXITCODE -ne 0 -or $actualTag -ne "v3.7.0") { throw "Build requires the pinned final v3.7.0 checkout, found '$actualTag'." }
# The external builder resolves non-DWC libraries beside the plugin. Stage the
# exact self-contained package already installed by the final upstream lock;
# avoid a second dependency resolution or npm executable lookup on Windows.
$viewerSource = Join-Path $upstreamRoot "node_modules\@duet3d\gcodeviewer"
$viewerTarget = Join-Path $pluginRoot "node_modules\@duet3d\gcodeviewer"
if ((Get-Content -LiteralPath (Join-Path $viewerSource "package.json") -Raw | ConvertFrom-Json).version -ne "3.7.0") { throw "Viewer must match final upstream version 3.7.0." }
if (-not (Test-Path -LiteralPath $viewerTarget)) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $viewerTarget) | Out-Null
    Copy-Item -LiteralPath $viewerSource -Destination $viewerTarget -Recurse
}
if ((Get-Content -LiteralPath (Join-Path $viewerTarget "package.json") -Raw | ConvertFrom-Json).version -ne "3.7.0") { throw "Plugin viewer dependency differs from its pin. Preserve it and resolve manually." }
Push-Location $upstreamRoot
try {
    node $buildScript $pluginRoot
    if ($LASTEXITCODE -ne 0) { throw "DWC plugin build failed (exit $LASTEXITCODE)." }
}
finally {
    Pop-Location
}
