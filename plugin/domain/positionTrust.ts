import type { DriverFaultState } from "./driverFault";

/** Display evidence only; command admission remains in the command gateway. */
export function positionTrust(connected: boolean, axes: Array<{ letter: string; homed: boolean }>, feedback: DriverFaultState): "UNKNOWN" | "REHOME" | "TRUSTED" {
  const xyz = axes.filter(axis => ["X", "Y", "Z"].includes(axis.letter));
  if (!connected || xyz.length !== 3 || new Set(xyz.map(axis => axis.letter)).size !== 3) return "UNKNOWN";
  if (xyz.some(axis => !axis.homed)) return "REHOME";
  if (!feedback.enabled || feedback.reason || feedback.axes.length === 0) return "UNKNOWN";
  if (feedback.axes.some(axis => axis.position === "REHOME" || axis.physical === "FAULT" || axis.latched === true)) return "REHOME";
  return xyz.every(axis => {
    const matches = feedback.axes.filter(item => item.axis === axis.letter);
    return matches.length === 1 && matches[0].position === "TRUSTED" && matches[0].physical === "OK" && matches[0].latched === false;
  }) ? "TRUSTED" : "UNKNOWN";
}

/** HOMED reports reference flags; it does not imply fresh physical driver proof. */
export function positionSummary(connected: boolean, axes: Array<{letter: string; homed: boolean}>, feedback: DriverFaultState, events: Array<{axis: string; state: string}>): 'UNKNOWN' | 'REHOME' | 'TRUSTED' | 'HOMED' {
  const xyz = axes.filter(axis => ['X','Y','Z'].includes(axis.letter));
  if (!connected || xyz.length !== 3 || new Set(xyz.map(axis => axis.letter)).size !== 3) return 'UNKNOWN';
  if (xyz.some(axis => !axis.homed) || events.some(item => ['FAULT','REHOME'].includes(item.state)) || (feedback.enabled && feedback.axes.some(item => item.physical === 'FAULT' || item.latched === true || item.position === 'REHOME'))) return 'REHOME';
  return positionTrust(connected, axes, feedback) === 'TRUSTED' ? 'TRUSTED' : 'HOMED';
}
