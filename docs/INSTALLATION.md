# Installation

Target DWC 3.7.0 with Object Model 3.7.1. Use Node.js 22.12 or newer, npm, Git and Windows PowerShell. From the repository root run:

```powershell
npm run setup:dwc
npm run build
```

Setup uses the upstream v3.7.0 tag and its npm lock. The build generates the renderer and packages the plugin using the upstream builder. Look for the ZIP under `plugin/`, named from the manifest ID and version.

Before an authorized installation, record the current version and retain a verified rollback ZIP and private profile backup. In an isolated compatible DWC installation, use the host's plugin installation control to select the audited ZIP. Confirm the manifest and availability of the CNC route and settings. Check that existing settings remain readable. Restore the previously verified package and compatible profile if validation fails.

Read [Safety](SAFETY.md) before enabling machine actions. The [optional logger](../raspberry-pi-lab/README.md) is installed separately.
