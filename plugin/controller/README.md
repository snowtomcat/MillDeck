# MillDeck controller companion

The companion is G-code, not a firmware change or background browser service.
It handles RRF driver-error events and requests M112 when the shared policy is
on. The policy defaults on; browser display preferences cannot disable it.
UNKNOWN/missing driver diagnostics are not themselves an event or proof of CLEAR.
Recovery is a separate, confirmed M999 request from the UI. No recovery macro is
required. M999 reruns controller startup; no automatic Home, Square or Resume is
requested by MillDeck.

## Files and locations

- `driver-error.g`: the firmware event hook, installed as `0:/sys/driver-error.g`.
- `milldeck-driver-policy.g`: default policy, normally `0:/sys/milldeck-driver-policy.g`.
  Its location may be changed in the managed wizard to an existing sys/macros directory.
  Select a new file or an exact existing MillDeck policy; unrelated macros and reserved
  firmware hooks cannot be used as managed policy destinations.
- Startup must contain a top-level `M98 P"0:/sys/milldeck-driver-policy.g"`, using the
  selected path. Installing a macro in a directory alone does not connect its event.

## Managed setup wizard

The plugin ZIP does not silently install controller files. In Drivers & Recovery,
choose MillDeck setup and open the companion wizard. Inspect proposed changes;
this step only reads files. Review the complete handler and proposed startup
contents, external spindle stop, fault light and loss of motor holding torque.

Installing requires a stable, same-origin IDLE session and explicit confirmation.
Every existing changed file is backed up and read back before any active target
is changed. Existing custom handlers require an additional replacement confirmation.
A backup does not preserve their custom functions in the new handler.
The policy and startup edits are written before the active event handler. The
operation is not atomic. Installation immediately connects the new response to
future fault events; it sends no G-code command. Never test faults during setup.

Loading the policy is a separate confirmation and M98 request. The wizard checks
installed contents, startup linkage and runtime globals. This is configuration
verification. Measure protective behavior separately on the machine.
M957 invokes the real handler and can halt a machine; it is not a harmless probe.

On a partial write, stop: do not reboot or activate. Inspect and restore the
reported backup files manually, then read back the restored contents. Backups
can contain private configuration; keep them private. Do not remove the plugin
and assume the installed controller policy disappeared.

## Optional local MOSFET lamp setup

`milldeck-light-setup.g` is separately downloadable in the wizard. Install it as
`0:/sys/milldeck-light-setup.g` only after reviewing the existing GPIO assignment.
L identifies an already configured **local** GPIO, C1 confirms the local MOSFET
lamp review, and Q selects integer frequency 1..5 Hz (default 2). The macro never
allocates a pin or takes a heater-owned output. A physical heater/bed MOSFET may
be used only when already assigned exclusively as the lamp GPIO. It cannot be
shared with an active temperature-controlled heater.

During separately authorized stationary setup, the invocation has the form
`M98 P"0:/sys/milldeck-light-setup.g" L<reviewed-index> C1 Q2`.
Replace the placeholder; do not copy it as a command. Do not run it from the
fault handler. To retain setup after restart, review its startup placement after
the original lamp M950 assignment. The fault handler only writes duty 0.5 after
checking the reviewed output exists and its frequency matches. A 24V MOSFET can
switch the light without a G4 loop. Check actual light behavior after HALT.
Reset the reviewed flag (`mdFaultLightReviewed`) before changing the GPIO mapping.

## Custom setup

Supply a macro path under `0:/sys/` or `0:/macros/`. MillDeck checks readability
and may detect a textual reference in the event hook. It never executes the
custom macro as a test, changes it, or treats its filename/content as proof of
safe behavior. Conditional/nested references and startup behavior require manual
review. The policy is shown as managed externally; no managed on/off checkbox
is offered. Driver diagnostics and confirmed controller recovery remain available.
The path and setup choice are browser preferences, not controller safety policy.

## Check the fault light and external spindle

Optional globals `mdFaultLightPort` and `mdFaultLightHz` declare a reviewed light
GP output and autonomous PWM frequency. Configure and check that output separately
before enabling this option. Leave both unset when not reviewed. Never use a
remote CAN, motor, spindle or safety output for this cosmetic operation: a CAN
write may wait for a response. No delayed G4 blink or M950 configuration belongs
in the fault path. Check whether the light keeps running after HALT under supervision.
The previous timed light pattern is not automatically copied into this handler.

M112 stops RRF motion but does not run arbitrary external Modbus stop/cooling
scripts. The existing delayed spindle/light scripts must not be inserted ahead
of M112. External spindle stopping, light behavior, Z holding-torque loss and
startup output actions must be verified on each installation. Initial tests
must be stationary with the spindle independently stopped. Do not repeat a moving
gantry obstruction test.

Only Experimental mode retains the legacy fault/rehome globals and native file
pause/cancel. Monitor only adds no such actions. Experimental jog stop is not guaranteed. Existing macros that
clear standard event globals must also clear `mdFaultValid` only after reviewed
recovery. Browser history remains separate from current hardware evidence.

## Explicit response modes (policy protocol v2)

The dashboard display switch affects the current browser. Required safety
indicators and retained fault warnings remain visible. Selecting Off in Drivers
& Recovery disables built-in browser monitoring. Restore the reviewed previous
handler through Controller Setup if the managed handler should stop responding.

- Legacy Monitor only records driver-event identity and diagnostics. The handler adds no
  M112, pause/cancel, reset/rehome latch, M98 or lamp-output command in this branch.
  Existing firmware/profile interlocks, previous faults and paused jobs are not cleared.
- Emergency stop uses M112 and is the default for a new companion installation.
- Individual recovery (Experimental) uses the previous file pause/cancel and individually
  validated reset workflow, WITHOUT M112. It does not guarantee paired-Y jog stop.
  Reset still needs profile opt-in, valid bindings, fresh feedback, IDLE and confirmation.

The requested UI mode changes browser display immediately. The shared controller
response changes only after explicit Apply/readback. Custom setup remains externally
managed; picking a requested mode cannot override its arbitrary handler.

Policy v1 ON migrates to Emergency; v1 OFF migrates to Experimental, preserving
its legacy actions. It is never silently migrated to Monitor only. Old companion
and policy files must be reviewed/upgraded together through the installer. Unknown
or inconsistent protocol-v2 runtime values fail to the handler's emergency default.
The plugin rejects managed manual reset unless the fresh v2 policy is Experimental.
Legacy/custom setups without protocol-v2 globals retain the existing opt-in checks.
