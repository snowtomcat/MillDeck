import type { AxisSnapshot } from './cncState';
import type { DriverFaultState } from './driverFault';
// Readout admission only. A displayed controller position is not certified
// physical position, nor proof that a driver feedback producer is fresh.
export function droPosition(letter: string, axes: AxisSnapshot[], connected: boolean,
  events: Array<{ axis: string; state: string }>, faults: DriverFaultState, machineStatus: string) {
  const matches = axes.filter(axis => axis.letter.toUpperCase() === letter);
  const axis = matches.length === 1 ? matches[0] : null;
  let reason: string | null = null;
  if (!connected) reason = 'OFFLINE';
  else if (['HALTED', 'STARTING', 'UPDATING', 'UNKNOWN'].includes(machineStatus.toUpperCase())) reason = 'UNAVAILABLE';
  else if (!axis) reason = 'NO DATA';
  else if (events.some(item => item.axis === letter && ['FAULT', 'REHOME'].includes(item.state))
    || (faults.enabled && faults.axes.some(item => item.axis === letter && (item.physical === 'FAULT' || item.latched === true || item.position === 'REHOME')))) reason = 'REHOME REQUIRED';
  else if (!axis.homed && letter !== "A") reason = 'NOT HOMED';
  else if (axis.workPosition === null || axis.machinePosition === null || !Number.isFinite(axis.workPosition) || !Number.isFinite(axis.machinePosition)) reason = 'NO DATA';
  return { letter, reason, relative: !reason && letter === "A" && !axis!.homed, work: reason ? null : axis!.workPosition, machine: reason ? null : axis!.machinePosition };
}

export function homedGroup(axes: AxisSnapshot[], letters: string[]) {
  return letters.length > 0 && letters.every(letter => {
    const matches = axes.filter(axis => axis.letter.toUpperCase() === letter);
    return matches.length === 1 && matches[0].homed;
  });
}
