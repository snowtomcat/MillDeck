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
  priority for event interpretation and safety. Not Configured / Display Only
  remain browser presentation choices and save immediately; legacy fault and
  admission policies are unchanged. Safety Integrated is read-only effective
  status from a reviewed profile, not an operator toggle.
- Optional Manual Driver Reset requires an enabled and reviewed physical
  axis binding, wrapper macro and feedback mapping. For independent reset in
  Display Only, import a reviewed binding with `driverReset.axes[].feedback`,
  the matching axis, one state and fault global per physical driver, and
  the rehome global. Verify the paired Y drivers individually.
- Reset requires connected same-origin SBC/DSF, a fresh controller snapshot,
  idle state, spindle-stop verification under the saved reset policy, confirmed driver alarm,
  operator confirmation and correlated post-reset readback. Support the
  affected axis before releasing holding torque. Home or square separately
  after a verified reset.

Manual reset offers **Spindle verification before reset** in Drivers & Recovery:
**Automatic verification** (the default for existing profiles) requires stopped
configured spindle outputs and connected, stopped VFD telemetry. Unconfigured
RRF spindle slots are ignored; unknown configured outputs block reset.
**Operator confirmation** supports installations without VFD telemetry. It requires
an additional, unchecked confirmation of spindle stop and safe axis release for
every reset attempt. Any reported spindle/VFD rotation still blocks reset.
Save the policy with Apply changes. It does not change motion admission or
controller macro safeguards. Compatible reset wrappers receive `S1` only for
operator-confirmed reset; absent `S` means automatic verification. Older macros
may impose their own spindle requirements. Review and back up controller macros
separately; installing the plugin does not replace them. A wrapper must account
for its own BUSY execution context while rejecting jobs and competing commands.
The dialog expires its physical snapshot and requires refresh and new confirmation.
Profiles and reset bindings follow the DWC cache storage setting: when Store
cache in this browser is enabled, another browser needs its own reviewed profile.
Back up profiles privately before importing or replacing them.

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


## Beta.6 driver modes and companion setup

The mode selector offers Hide driver status (browser-only; controller response
unchanged), Monitor only (display/log without new stop/rehome actions), Emergency
stop — M112 (default), and Manual recovery — Experimental (legacy, no M112).
Existing interlocks and fault latches are never cleared by changing this choice.
Display saves immediately; the actual shared controller response changes only
with explicit Apply and readback. The requested and checked responses are separate.

Controller setup offers MillDeck managed installation or Custom external integration.
Review files, backups, startup changes and machine prerequisites before connecting
the handler. Loading its policy is a separate confirmed M98 action. Custom setup
cannot be overridden by a browser choice. See the [companion guide](../plugin/controller/README.md).

Upgrade handler and policy together. Known v1 ON maps to Emergency; known v1 OFF
maps to Experimental to preserve existing actions, never silently to Monitor only.
Unknown/inconsistent new runtime policy fails to Emergency in the handler; managed
manual reset is denied unless the fresh v2 response is Experimental. Profile opt-in,
validated bindings, IDLE, feedback and confirmation still apply. Legacy/custom
setups retain their existing independent reset checks.

Experimental cannot guarantee paired-Y jog stop. External VFD stop and PWM light
behavior after HALT require separate physical acceptance. Initial tests must be
stationary with the spindle independently stopped; do not repeat a moving Y
obstruction test. No hardware actions occur just by installing the plugin ZIP.


### Beta7 driver settings candidate

The three large radio options are Off, Emergency stop (M112), and Individual
recovery (Experimental, without M112). Selection is not controller activation.
The dashboard display switch is browser-local; critical alerts and the Driver
Recovery button in the Machine tab remain available. Axis configuration is shown
only for Individual recovery; selecting it never enables reset without the saved
profile opt-in, valid bindings and existing admission checks.

Off disables built-in browser monitoring. It does not silently disable an
installed controller handler. Controller setup can restore a user-reviewed
previous driver-error.g from an explicit backup path: inspect contents, confirm,
back up the current handler, write and read back the previous one. No G-code is
sent. Policy/startup files remain; inspect any custom dependencies separately.
If no previous handler exists, removal needs a separately reviewed procedure;
this candidate never deletes a controller file. Native RRF reaction must not be
represented as guaranteed immediate paired-axis jog protection.

The companion handler and policy protocol remain v2, unchanged from beta6.
Existing beta5 installations must use the reviewed migration/setup workflow;
do not mix files by filename alone. Physical installation, stop, lighting and
recovery acceptance are outstanding. This is a local test candidate, not public
release approval.
