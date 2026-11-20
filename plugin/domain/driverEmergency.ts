import { globalValue } from './modelFeedback';
import { discoverAxisDrivers, driverId, nativeDriverStatus, type DriverModel } from './driverDiscovery';
export const GUARD_VERSION = 2;
export const POLICY_PATH = '0:/sys/milldeck-driver-policy.g';
export const HANDLER_PATH = '0:/sys/driver-error.g';
export type ModelRecord = Record<string, unknown>;
export const record = (value: unknown): ModelRecord => value !== null && typeof value === 'object' ? value as ModelRecord : {};
export function controllerStatus(model: unknown): string { return String(record(record(model).state).status ?? 'unknown').toLowerCase(); }
export function controllerUptime(model: unknown): number | null {
  const value = record(record(model).state).upTime;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}
export type FaultResponse = 'monitor' | 'emergency' | 'experimental';
export const FAULT_RESPONSES: FaultResponse[] = ['monitor','emergency','experimental'];
export function isFaultResponse(value: unknown): value is FaultResponse {return value==='monitor'||value==='emergency'||value==='experimental';}
export function policyResponse(model: unknown): FaultResponse | null {
  const mode = globalValue(model,'mdFaultResponse');
  if (globalValue(model,'mdFaultPolicyVersion') !== 2 || !isFaultResponse(mode)) return null;
  return globalValue(model,'mdFaultStopEnabled') === (mode === 'emergency') ? mode : null;
}
export function manualRecoveryPermitted(model: unknown): boolean {
  const version=globalValue(model,'mdFaultPolicyVersion');
  return version === undefined || version === null || version === 1 || (version === 2 && policyResponse(model) === 'experimental');
}
export function policyEnabled(model: unknown): boolean | null {
  const response=policyResponse(model);return response===null?null:response==='emergency';
}
export function legacyPolicyCode(enabled: boolean): string {
  return `; MillDeck shared controller policy v1. Load from config.g at startup.\nif exists(global.mdFaultStopEnabled)\n  set global.mdFaultStopEnabled = ${enabled}\nelse\n  global mdFaultStopEnabled = ${enabled}\nif exists(global.mdFaultPolicyVersion)\n  set global.mdFaultPolicyVersion = 1\nelse\n  global mdFaultPolicyVersion = 1\n`;
}
export function policyCode(choice: FaultResponse | boolean): string {
  const response=typeof choice==='boolean'?(choice?'emergency':'experimental'):choice;
  if(!FAULT_RESPONSES.includes(response))throw new Error('Invalid driver fault response');
  const enabled=response==='emergency';
  return `; MillDeck shared controller policy v2. Load from config.g at startup.\nif exists(global.mdFaultResponse)\n  set global.mdFaultResponse = "${response}"\nelse\n  global mdFaultResponse = "${response}"\nif exists(global.mdFaultStopEnabled)\n  set global.mdFaultStopEnabled = ${enabled}\nelse\n  global mdFaultStopEnabled = ${enabled}\nif exists(global.mdFaultPolicyVersion)\n  set global.mdFaultPolicyVersion = 2\nelse\n  global mdFaultPolicyVersion = 2\n`;
}
export function policyFileResponse(text: string): FaultResponse | null {
  const value=text.replace(/\r\n/g,'\n');
  for(const mode of FAULT_RESPONSES)if(value===policyCode(mode))return mode;
  if(value===legacyPolicyCode(true))return 'emergency';
  if(value===legacyPolicyCode(false))return 'experimental';
  return null;
}
export interface FaultEvidence { axis: string; label: string; board: number; driver: number; source: 'physical' | 'controller-event'; sequence: number; }
export function faultEvidence(model: unknown): FaultEvidence[] {
  const m = record(model) as DriverModel;
  const board = globalValue(model, 'mdFaultBoard'), driver = globalValue(model, 'mdFaultDriver');
  const event = globalValue(model, 'mdFaultValid') === true && typeof board === 'number' && Number.isInteger(board) && board >= 0 &&
    typeof driver === 'number' && Number.isInteger(driver) && driver >= 0;
  const count = globalValue(model, 'mdFaultCount');
  const sequence = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : 0;
  const result: FaultEvidence[] = [];
  for (const axis of ['X', 'Y', 'Z', 'A']) {
    const ids = discoverAxisDrivers(m, axis);
    ids?.forEach((id, index) => {
      const reported = event && id.board === board && id.driver === driver;
      if (reported || nativeDriverStatus(m, id) === 512) result.push({ axis, label: ids.length > 1 ? axis + (index + 1) : axis,
        ...id, source: reported ? 'controller-event' : 'physical', sequence: sequence });
    });
  }
  if (event && !result.some(item => item.board === board && item.driver === driver)) result.push({axis:'',label:`Driver ${board}.${driver}`,board,driver,source:'controller-event',sequence:sequence});
  return result;
}
export function mergeFaultEvidence(previous: FaultEvidence[], next: FaultEvidence[]): FaultEvidence[] {
  const values = new Map(previous.map(item => [driverId(item), item]));
  next.forEach(item => values.set(driverId(item), item));
  return [...values.values()];
}
export function assertRecoveryAdmission(model: unknown, confirmed: boolean): void {
  if (!confirmed) throw new Error('Inspect the machine and confirm controller recovery');
  if (controllerStatus(model) !== 'halted') throw new Error('Controller recovery requires a verified HALTED state');
  if (controllerUptime(model) === null) throw new Error('Controller session is unknown');
}
export function assertRestartOutcome(before: unknown, after: unknown): void {
  const oldTime = controllerUptime(before), newTime = controllerUptime(after);
  if (oldTime === null || newTime === null || newTime >= oldTime) throw new Error('Restart not verified; do not retry automatically');
  if (controllerStatus(after) !== 'idle') throw new Error('Controller is not IDLE after restart; inspect persistent faults');
  if (faultEvidence(after).length) throw new Error('Driver fault remains after restart');
}

export function startupLoadsPolicy(text: string, path: string = POLICY_PATH): boolean {
  return text.replace(/\r\n/g, '\n').split('\n').some(line => {
    const match = /^M98\s+P"([^"]+)"\s*(?:;.*)?$/i.exec(line);
    return match?.[1] === path;
  });
}
