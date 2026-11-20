; MillDeck optional local MOSFET lamp setup. Review the GPIO assignment before running.
; L = existing local GPIO index, C1 = reviewed local MOSFET lamp, Q = integer Hz (1..5, default 2).
; Do not use a heater-owned, remote CAN, motor, spindle or safety output.
; Run only during supervised stationary setup; this is not an emergency-path macro.
if !exists(param.L) || !exists(param.C)
  abort "Specify reviewed local lamp GPIO L and confirmation C1"
if param.C != 1
  abort "Local MOSFET lamp assignment must be reviewed first"
if param.L < 0 || param.L != floor(param.L) || param.L >= limits.gpOutPorts
  abort "Invalid lamp GPIO index"
if param.L >= #state.gpOut
  abort "Lamp GPIO must already be configured with M950"
if state.gpOut[param.L] = null
  abort "Lamp GPIO is not configured; do not take a heater pin automatically"
var hz = 2
if exists(param.Q)
  set var.hz = param.Q
if var.hz < 1 || var.hz > 5 || var.hz != floor(var.hz)
  abort "Use an integer lamp frequency from 1 to 5 Hz"
M950 P{param.L} Q{var.hz}
if state.gpOut[param.L].freq != var.hz
  abort "Lamp PWM frequency readback failed"
if exists(global.mdFaultLightPort)
  set global.mdFaultLightPort = param.L
else
  global mdFaultLightPort = param.L
if exists(global.mdFaultLightHz)
  set global.mdFaultLightHz = var.hz
else
  global mdFaultLightHz = var.hz
if exists(global.mdFaultLightReviewed)
  set global.mdFaultLightReviewed = true
else
  global mdFaultLightReviewed = true
echo "Lamp PWM prepared; post-HALT operation still requires physical acceptance"
