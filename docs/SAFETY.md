# Safety

Firmware limits, homing requirements, fault handling and hardware interlocks remain authoritative. A software halt depends on a working connection. Use a separate hardware emergency stop. Never send the preview fixtures to hardware.

Require reviewed macro bindings, valid machine state and operator confirmation where applicable. Probing and Return W0 require clearance and a verified stopped spindle. A machine-coordinate Z move is not a return to work XY zero. Prepare uploads without execution. Start requires the confirmed file and cancel requires PAUSED. Driver reset requires fresh correlated readback and does not restore position trust. Verify homing separately.

Validate admission with synthetic tests first. Physical acceptance requires explicit authorization, an operator present, reviewed limits and bindings, backups and a verified rollback package.
