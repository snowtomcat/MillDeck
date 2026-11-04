import { globalValue } from './modelFeedback';
import type { DriverEventMapping } from './driverEvents';
export interface DriverResetBinding { axis: string; board: number; drivers: number[]; macro: string; enabled: boolean; feedback?: DriverEventMapping }
export interface DriverResetSettings { enabled: boolean; axes: DriverResetBinding[] }
export function resetFeedbackMapping(binding: DriverResetBinding, events: { enabled: boolean; axes: DriverEventMapping[] }, shared: boolean) {
  if (events.enabled) return events.axes.find(mapping => mapping.axis === binding.axis);
  if (!shared && !events.axes.length) return binding.feedback;
  return undefined;
}

export function resetReadback(model: any, binding: DriverResetBinding, mapping: DriverEventMapping) {
  const statuses = binding.drivers.map(index => model?.boards?.[binding.board]?.drivers?.[index]?.status);
  const known = statuses.length > 0 && statuses.every(value => Number.isSafeInteger(value) && value >= 0);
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
