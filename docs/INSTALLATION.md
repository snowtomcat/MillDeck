# Installation

Target DWC 3.7.0 with Object Model 3.7.1. Use Node.js 22.12 or newer, npm, Git and Windows PowerShell. From the repository root run:

```powershell
npm run setup:dwc
npm run build
```

Setup uses the upstream v3.7.0 tag and its npm lock. The build generates the renderer and packages the plugin using the upstream builder. Look for the ZIP under `plugin/`, named from the manifest ID and version.

Before an authorized installation, record the current version and retain a verified rollback ZIP and private profile backup. In an isolated compatible DWC installation, use the host's plugin installation control to select the audited ZIP. Confirm the manifest and availability of the CNC route and settings. Check that existing settings remain readable. Restore the previously verified package and compatible profile if validation fails.

For display without a machine file, enable the built-in X/Y/Z mapping in **Drivers & Recovery**. This preference is off by default and is saved per browser. The display reads the existing RRF globals and shows UNKNOWN when they do not establish a status. Valid legacy files and existing profile mappings keep their priority. The built-in display has no effect on command checks or reset eligibility. For independently configured reset, import reviewed bindings with an optional `driverReset.axes[].feedback` object containing the matching `axis`, one `stateGlobals` and one `faultGlobals` entry per physical driver, and `rehomeGlobal`. Enable Manual Driver Reset explicitly. A valid legacy mapping or an explicit driver-event profile mapping keeps precedence. It requires no upload to the controller.

Read [Safety](SAFETY.md) before enabling machine actions. The [optional logger](../raspberry-pi-lab/README.md) is installed separately.
