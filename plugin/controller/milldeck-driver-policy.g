; MillDeck shared controller policy v2. Load from config.g at startup.
if exists(global.mdFaultResponse)
  set global.mdFaultResponse = "emergency"
else
  global mdFaultResponse = "emergency"
if exists(global.mdFaultStopEnabled)
  set global.mdFaultStopEnabled = true
else
  global mdFaultStopEnabled = true
if exists(global.mdFaultPolicyVersion)
  set global.mdFaultPolicyVersion = 2
else
  global mdFaultPolicyVersion = 2
