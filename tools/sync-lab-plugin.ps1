[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
node (Join-Path $PSScriptRoot "prepare-cnc-viewer.mjs")
if ($LASTEXITCODE -ne 0) { throw "CNC viewer generation failed" }
$repoRoot = Split-Path -Parent $PSScriptRoot
$sourceRoot = Join-Path $repoRoot "plugin"
$upstreamRoot = Join-Path $repoRoot ".upstream\DuetWebControl-3.7.0"
$pluginsRoot = Join-Path $upstreamRoot "src\plugins"
$targetRoot = Join-Path $pluginsRoot "DWCCNC"

if (-not (Test-Path -LiteralPath (Join-Path $upstreamRoot "package.json"))) {
    throw "DWC source is missing. Run .\tools\setup-dwc.ps1 first."
}

$resolvedPluginsRoot = [System.IO.Path]::GetFullPath($pluginsRoot).TrimEnd('\') + '\'
$resolvedTargetRoot = [System.IO.Path]::GetFullPath($targetRoot)
if (-not $resolvedTargetRoot.StartsWith($resolvedPluginsRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to sync outside the DWC plugin directory: $resolvedTargetRoot"
}

if (Test-Path -LiteralPath $targetRoot) {
    Remove-Item -LiteralPath $targetRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $targetRoot | Out-Null

$sourceItems = @("dwc", "renderer", "components", "composables", "controller", "domain", "infrastructure", "lab", "layouts", "settings", "CNCPage.vue", "index.ts", "plugin.json")
foreach ($item in $sourceItems) {
    Copy-Item -LiteralPath (Join-Path $sourceRoot $item) -Destination $targetRoot -Recurse
}

Write-Host "Synced DWCCNC Lab plugin to $targetRoot"

$mainPath = Join-Path $upstreamRoot "src\main.ts"
$mainText = [System.IO.File]::ReadAllText($mainPath).Replace("`r`n", "`n")
$bootstrapMarker = "// DWCCNC_LAB_BOOTSTRAP"
if (-not $mainText.Contains($bootstrapMarker)) {
    $mountLine = 'app.mount("#app");'
    $bootstrap = @'
app.mount("#app");

// DWCCNC_LAB_BOOTSTRAP
const dwcCncLabQuery = new URLSearchParams(window.location.search);
const dwcCncHostedLab = import.meta.env.VITE_DWCCNC_HOSTED_LAB === "1";
let dwcCncRememberedLab = false;
try { dwcCncRememberedLab = sessionStorage.getItem("dwccnc.localLab") === "1"; } catch { /* Query-only fallback. */ }
const dwcCncLocalLab = import.meta.env.DEV && ["127.0.0.1", "localhost"].includes(window.location.hostname) && (dwcCncLabQuery.get("dwccncLab") === "1" || dwcCncRememberedLab);
if (dwcCncLocalLab) { try { sessionStorage.setItem("dwccnc.localLab", "1"); } catch { /* Query-only fallback. */ } }
void (async () => {
	if (dwcCncHostedLab || dwcCncLocalLab) {
		await import("@/plugins/DWCCNC");
		const { useUiStore: useDwcCncLabUiStore } = await import("@/stores/ui");
		useDwcCncLabUiStore().showConnectDialog = false;
		const { default: dwcCncLabRouter } = await import("@/router");
		const dwcCncLabPath = window.location.pathname === "/" ? "/Plugins/DWCCNC" : window.location.pathname;
		await dwcCncLabRouter.replace(dwcCncLabPath + window.location.search);
	}
})();
'@
    if (-not $mainText.Contains($mountLine)) {
        throw "Could not find the DWC mount point needed for the Lab Mode bootstrap."
    }
    $mainText = $mainText.Replace($mountLine, $bootstrap.TrimEnd())
    [System.IO.File]::WriteAllText($mainPath, $mainText)
    Write-Host "Added the local-only DWCCNC bootstrap to DWC src\main.ts"
}

# Upgrade only the known older local bootstrap. Production behavior is untouched.
$mainText = [System.IO.File]::ReadAllText($mainPath).Replace("`r`n", "`n")
$oldLocalLab = 'const dwcCncLocalLab = import.meta.env.DEV && ["127.0.0.1", "localhost"].includes(window.location.hostname) && dwcCncLabQuery.get("dwccncLab") === "1";'
$newLocalLab = @'
let dwcCncRememberedLab = false;
try { dwcCncRememberedLab = sessionStorage.getItem("dwccnc.localLab") === "1"; } catch { /* Query-only fallback. */ }
const dwcCncLocalLab = import.meta.env.DEV && ["127.0.0.1", "localhost"].includes(window.location.hostname) && (dwcCncLabQuery.get("dwccncLab") === "1" || dwcCncRememberedLab);
if (dwcCncLocalLab) { try { sessionStorage.setItem("dwccnc.localLab", "1"); } catch { /* Query-only fallback. */ } }
'@
if ($mainText.Contains($oldLocalLab)) {
    [System.IO.File]::WriteAllText($mainPath, $mainText.Replace($oldLocalLab, $newLocalLab.TrimEnd()))
}

$appPath = Join-Path $upstreamRoot "src\App.vue"
$uiPath = Join-Path $upstreamRoot "src\stores\ui.ts"
$uiText = [System.IO.File]::ReadAllText($uiPath)
$oldDialogDefault = 'showConnectDialog: import.meta.env.DEV,'
$labDialogDefault = @'
showConnectDialog: import.meta.env.DEV && !(() => {
            if (!["127.0.0.1", "localhost"].includes(window.location.hostname)) return false;
            if (new URLSearchParams(window.location.search).get("dwccncLab") === "1") return true;
            try { return sessionStorage.getItem("dwccnc.localLab") === "1"; } catch { return false; }
        })(), // DWCCNC_LAB_NO_CONNECT_FLASH
'@
if ($uiText.Contains($oldDialogDefault)) {
    [System.IO.File]::WriteAllText($uiPath, $uiText.Replace($oldDialogDefault, $labDialogDefault.TrimEnd()))
}
$appText = [System.IO.File]::ReadAllText($appPath).Replace("`r`n", "`n")
$autoConnectMarker = "// DWCCNC_LAB_DISABLE_AUTO_CONNECT"
if (-not $appText.Contains($autoConnectMarker)) {
    $autoConnectBlock = @'
if (!import.meta.env.DEV) {
	machineStore.connect().catch((e) => console.warn(e));
}
'@
    $labSafeAutoConnectBlock = @'
// DWCCNC_LAB_DISABLE_AUTO_CONNECT
if (!import.meta.env.DEV && import.meta.env.VITE_DWCCNC_HOSTED_LAB !== "1") {
	machineStore.connect().catch((e) => console.warn(e));
}
'@
    $autoConnectBlock = $autoConnectBlock.Replace("`r`n", "`n")
    $labSafeAutoConnectBlock = $labSafeAutoConnectBlock.Replace("`r`n", "`n")
    if (-not $appText.Contains($autoConnectBlock.TrimEnd())) {
        throw "Could not find the DWC auto-connect block needed for hosted Lab Mode."
    }
    $appText = $appText.Replace($autoConnectBlock.TrimEnd(), $labSafeAutoConnectBlock.TrimEnd())
    [System.IO.File]::WriteAllText($appPath, $appText)
    Write-Host "Disabled DWC auto-connect for hosted Lab Mode"
}
