; MillDeck driver-error handler v2. Review and install separately from the plugin ZIP.
; All driver_error events use the same emergency policy, independent of axis/UI mode.
if !exists(param.B) || !exists(param.D) || !exists(param.P)
  abort "Driver error event context required"
if exists(global.mdFaultBoard)
  set global.mdFaultBoard = param.B
else
  global mdFaultBoard = param.B
if exists(global.mdFaultDriver)
  set global.mdFaultDriver = param.D
else
  global mdFaultDriver = param.D
if exists(global.mdFaultStatus)
  set global.mdFaultStatus = param.P
else
  global mdFaultStatus = param.P
if exists(global.mdFaultValid)
  set global.mdFaultValid = true
else
  global mdFaultValid = true
if exists(global.mdFaultCount)
  set global.mdFaultCount = global.mdFaultCount + 1
else
  global mdFaultCount = 1
var response = "emergency"
if exists(global.mdFaultPolicyVersion) && exists(global.mdFaultStopEnabled)
  if global.mdFaultPolicyVersion = 2 && exists(global.mdFaultResponse)
    if global.mdFaultResponse = "monitor" && global.mdFaultStopEnabled = false
      set var.response = "monitor"
    elif global.mdFaultResponse = "experimental" && global.mdFaultStopEnabled = false
      set var.response = "experimental"
  elif global.mdFaultPolicyVersion = 1 && global.mdFaultStopEnabled = false
    ; Preserve the accepted v1 OFF behavior; never silently convert it to monitor-only.
    set var.response = "experimental"
if var.response != "monitor"
  ; Optional preconfigured LOCAL lamp only. No CAN transactions or timing loops belong here.
  ; milldeck-light-setup.g validates the index/frequency separately, before fault testing.
  if exists(global.mdFaultLightReviewed) && exists(global.mdFaultLightPort) && exists(global.mdFaultLightHz)
    if global.mdFaultLightReviewed = true
      if global.mdFaultLightPort >= 0 && global.mdFaultLightPort < limits.gpOutPorts
        if global.mdFaultLightPort < #state.gpOut
          if state.gpOut[global.mdFaultLightPort] != null
            if state.gpOut[global.mdFaultLightPort].freq = global.mdFaultLightHz
              M42 P{global.mdFaultLightPort} S0.5
if var.response = "monitor"
  echo "MillDeck driver fault reported; monitor only. No stop or recovery action requested."
elif var.response = "emergency"
  echo "MillDeck driver fault: " ^ param.B ^ "." ^ param.D ^ "; emergency stop requested"
  M112
else
  ; Retained experimental event/rehome feedback, discovered by axis letter and complete driver ID.
  var axis = 0
  while var.axis < #move.axes
    var slot = 0
    while var.slot < #move.axes[var.axis].drivers
      if move.axes[var.axis].drivers[var.slot] = ("" ^ param.B ^ "." ^ param.D)
        if move.axes[var.axis].letter = "X"
          if exists(global.driverXFault)
            set global.driverXFault = true
          else
            global driverXFault = true
          if exists(global.driverXState)
            set global.driverXState = "FAULT"
          else
            global driverXState = "FAULT"
          if exists(global.rehomeXRequired)
            set global.rehomeXRequired = true
          else
            global rehomeXRequired = true
        elif move.axes[var.axis].letter = "Y"
          if exists(global.driverYState)
            set global.driverYState = "FAULT"
          else
            global driverYState = "FAULT"
          if exists(global.rehomeYRequired)
            set global.rehomeYRequired = true
          else
            global rehomeYRequired = true
          if var.slot = 0
            if exists(global.driverY1Fault)
              set global.driverY1Fault = true
            else
              global driverY1Fault = true
            if exists(global.driverY1State)
              set global.driverY1State = "FAULT"
            else
              global driverY1State = "FAULT"
          elif var.slot = 1
            if exists(global.driverY2Fault)
              set global.driverY2Fault = true
            else
              global driverY2Fault = true
            if exists(global.driverY2State)
              set global.driverY2State = "FAULT"
            else
              global driverY2State = "FAULT"
        elif move.axes[var.axis].letter = "Z"
          if exists(global.driverZFault)
            set global.driverZFault = true
          else
            global driverZFault = true
          if exists(global.driverZState)
            set global.driverZState = "FAULT"
          else
            global driverZState = "FAULT"
          if exists(global.rehomeZRequired)
            set global.rehomeZRequired = true
          else
            global rehomeZRequired = true
        elif move.axes[var.axis].letter = "A"
          if exists(global.driverAFault)
            set global.driverAFault = true
          else
            global driverAFault = true
          if exists(global.driverAState)
            set global.driverAState = "FAULT"
          else
            global driverAState = "FAULT"
          if exists(global.rehomeARequired)
            set global.rehomeARequired = true
          else
            global rehomeARequired = true
      set var.slot = var.slot + 1
    set var.axis = var.axis + 1
  ; With emergency stop disabled retain the reviewed pause/cancel behavior for file jobs.
  if job.duration != null
    if state.status = "processing"
      M25
    if state.status = "paused"
      M0
    if job.duration != null
      abort "Driver fault: file cancellation not verified"
  echo "MillDeck driver fault reported; EXPERIMENTAL legacy recovery. Jog stop is not guaranteed."
