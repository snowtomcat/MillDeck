[CmdletBinding()]
param(
    [int]$Port = 3001
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$upstreamRoot = Join-Path $repoRoot ".upstream\DuetWebControl-3.7.0"
$upstreamPackage = Get-Content -LiteralPath (Join-Path $upstreamRoot "package.json") -Raw | ConvertFrom-Json
if ($upstreamPackage.version -ne "3.7.0") { throw "Mock Lab requires final DWC 3.7.0, found '$($upstreamPackage.version)'." }

& (Join-Path $PSScriptRoot "sync-lab-plugin.ps1")

Write-Host ""
Write-Host "DWCCNC Lab: http://127.0.0.1:$Port/Plugins/DWCCNC?dwccncLab=1"
Write-Host "Do not use DWC Connect for Lab Mode; there is no controller endpoint."
Write-Host "Press Ctrl+C to stop the lab server."
Write-Host ""

Push-Location $upstreamRoot
try {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        npm run dev -- --host 127.0.0.1 --port $Port --strictPort
    }
    elseif (Get-Command pnpm -ErrorAction SilentlyContinue) {
        pnpm dev --host 127.0.0.1 --port $Port --strictPort
    }
    else {
        throw "Neither npm nor pnpm is available. Install Node.js tooling or run .\tools\setup-dwc.ps1."
    }
}
finally {
    Pop-Location
}
