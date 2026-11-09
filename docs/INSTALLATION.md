# Installation

MillDeck uses plugin ID `DWCCNC` and targets Duet Web Control 3.7.0 with
Object Model 3.7.1. Beta58 keeps the beta57 profile schema.

## Fresh installation

1. Use the DWC plugin installer to select the verified DWCCNC ZIP. In
   standalone mode DWC installs the web plugin from the ZIP. In SBC mode use
   the DWC installer on the DSF host, which handles its plugin storage.
2. Verify the version and open CNC Control. Check the profile before enabling
   any controls. Keep hardware-specific features disabled until validated.
3. On failure, record the installer error and check the ZIP CRC, version and
   manifest. Inspect the installed plugin state before retrying or restoring
   the previous package.

## Upgrade and rollback

1. Export the CNC profile privately and record the installed version. Keep a
   verified copy of the exact accepted beta57 ZIP, with its checksum.
2. Install beta58 under the same plugin ID. Verify that the saved profile,
   axis bindings and settings are still present before sending commands.
3. If validation fails, restore the verified beta57 ZIP through DWC and
   compare the loaded profile with the backup. Restore the backup only if
   needed. Do not assume settings survive removal or a change of browser.
   Confirm controller state before any resumption of operation.

## Driver feedback and recovery

- With feedback unconfigured, ordinary controls use the existing admission
  rules.
- Display Only is a per-browser preference. It reads the built-in X/Y/Z
  mapping without an external JSON file. Missing data reads UNKNOWN.
  This display does not grant reset permission or interlock movement.
- A valid legacy driver-events file or configured profile mapping retains
  priority. Existing driver-event admission and separately configured strict
  interlocks retain their behavior.
- Optional Manual Driver Reset requires an enabled and reviewed physical
  axis binding, wrapper macro and feedback mapping. For independent reset in
  Display Only, import a reviewed binding with `driverReset.axes[].feedback`,
  the matching axis, one state and fault global per physical driver, and
  the rehome global. Verify the paired Y drivers individually.
- Reset requires connected same-origin SBC/DSF, a fresh controller snapshot,
  idle state, verified stopped spindle and VFD, confirmed driver alarm,
  operator confirmation and correlated post-reset readback. Support the
  affected axis before releasing holding torque. Home or square separately
  after a verified reset.

Mock Lab checks use synthetic data. They do not qualify hardware installation,
physical movement, reset wiring, recovery macros or post-reset homing.
See [Safety](SAFETY.md) and [Releasing](RELEASING.md).

For a local build use Node.js 22.12 or newer, npm, Git and Windows PowerShell:

```powershell
npm run setup:dwc
npm run build
```

The package builder writes the versioned ZIP under `plugin/`. The
[optional logger](../raspberry-pi-lab/README.md) is installed separately.
