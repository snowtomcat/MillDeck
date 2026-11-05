import { discoverAxisDrivers, driverBoardIndex, driverId, nativeDriverStatus, type DriverModel, type PhysicalDriver } from './driverDiscovery';
import { globalValue } from './modelFeedback';
import type { DriverEventMapping } from './driverEvents';
export type DriverResetBinding = { axis: string; macro: string; enabled: boolean; feedback?: DriverEventMapping } & (
  { board: number; drivers: number[]; driverIds?: never } |
  { driverIds: string[]; board?: never; drivers?: never }
);

export function resetDriverCount(binding: DriverResetBinding): number {
  return (binding.driverIds ?? binding.drivers).length;
}

export function resetTargetMatches(model: DriverModel, binding: DriverResetBinding, detected: PhysicalDriver[]): boolean {
  // Keep assignment order: feedback globals for a paired axis are positional.
  if (detected.length !== resetDriverCount(binding)) return false;
  if (binding.driverIds) return detected.every((id, index) => driverId(id) === binding.driverIds[index]);
  return detected.every((id, index) => driverBoardIndex(model, id.board) === binding.board && id.driver === binding.drivers[index]);
}

export function requireResetTargets(model: DriverModel, binding: DriverResetBinding): string[] {
  const detected = discoverAxisDrivers(model, binding.axis);
  if (!detected) throw new Error('Complete controller driver assignment is required for reset');
  if (!resetTargetMatches(model, binding, detected)) throw new Error('Reset binding differs from the controller driver assignment');
  return detected.map(driverId);
}
export interface DriverResetSettings { enabled: boolean; axes: DriverResetBinding[] }
export function resetFeedbackMapping(binding: DriverResetBinding, events: { enabled: boolean; axes: DriverEventMapping[] }, shared: boolean) {
  if (events.enabled) return events.axes.find(mapping => mapping.axis === binding.axis);
  if (!shared && !events.axes.length) return binding.feedback;
  return undefined;
}

export function resetReadback(model: any, binding: DriverResetBinding, mapping: DriverEventMapping) {
  const detected = discoverAxisDrivers(model, binding.axis);
  const statuses = detected && resetTargetMatches(model, binding, detected)
    ? detected.map(id => nativeDriverStatus(model, id))
    : Array.from({ length: resetDriverCount(binding) }, () => undefined);
  const known = statuses.length > 0 && statuses.every(value => typeof value === 'number');
  return { known, fault: known && statuses.some(value => value === 512),
    clear: known && statuses.every(value => value === 0),
    rehome: globalValue(model, mapping.rehomeGlobal) === true,
    latchesClear: mapping.faultGlobals.every(name => globalValue(model, name) === false), statuses };
}
export function assertResetSafeState(model: any) {
  if (String(model?.state?.status).toLowerCase() !== 'idle') throw new Error('Reset requires an idle controller');
  const spindles = model?.spindles;
  if (!Array.isArray(spindles) || spindles.length === 0 || !spindles.every(spindle => spindle && spindle.state === 'stopped' && spindle.current === 0)) throw new Error('All spindle outputs must report stopped and zero RPM');
  // This machine's VFD is separately driven; configured event globals must also
  // establish its stopped state. Unknown/disconnected VFD is not stopped.
  if (globalValue(model, 'vfdConnected') !== true || globalValue(model, 'vfdRunning') !== false || globalValue(model, 'vfdActualRpm') !== 0) throw new Error('Known connected and stopped VFD feedback required');
}
export function assertResetAdmission(model: any, binding: DriverResetBinding, mapping: DriverEventMapping) {
  if (!binding.enabled || binding.axis !== mapping.axis) throw new Error('Reset requires an enabled matching axis');
  requireResetTargets(model, binding);
  const count = resetDriverCount(binding);
  if (mapping.stateGlobals.length !== count || mapping.faultGlobals.length !== count) {
    throw new Error('Reset feedback requires one state and fault global per assigned driver');
  }
  assertResetSafeState(model);
  if (mapping === binding.feedback) {
    const states = mapping.stateGlobals.map(name => globalValue(model, name));
    const faults = mapping.faultGlobals.map(name => globalValue(model, name));
    if (states.some(state => state !== 'OK' && state !== 'FAULT') || faults.some(fault => typeof fault !== 'boolean')) {
      throw new Error('Independent reset requires known state and fault globals for every bound driver');
    }
  }
  const reading = resetReadback(model, binding, mapping);
  if (!reading.known || !reading.fault || reading.statuses.some(value => value !== 0 && value !== 512)) throw new Error('A mapped external-driver fault (512), with known status for every paired driver, is required');
  if (typeof globalValue(model, mapping.rehomeGlobal) !== 'boolean') throw new Error('Rehome global is unavailable');
  return reading;
}
export function driverResetCode(binding: DriverResetBinding, operation: number) {
  if (!Number.isSafeInteger(operation) || operation < 1 || operation > 2147483647) throw new Error('Invalid reset operation');
  return `M98 P"${binding.macro}" R${operation}`;
}
export function assertResetOutcome(model: any, binding: DriverResetBinding, mapping: DriverEventMapping, operation: number) {
  const reading = resetReadback(model, binding, mapping);
  if (!reading.clear || !reading.latchesClear || !reading.rehome || globalValue(model, 'cncResetOperation') !== operation || globalValue(model, 'cncResetAxis') !== binding.axis || globalValue(model, 'cncResetOutcome') !== 'success') throw new Error('Reset not verified; inspect driver status and rehome requirement. No automatic retry.');
  return reading;
}
