import type { DriverEventSettings } from './driverEvents';
import { assertProfileAdmission } from './profileAdmission';
export function parseSharedDriverEvents(text: string): DriverEventSettings {
  if (text.length > 16384) throw new Error('Shared driver-event file exceeds 16 KiB');
  const value = JSON.parse(text);
  if (!value || value.kind !== 'dwccnc-driver-events' || value.schemaVersion !== 1 || Object.keys(value).some(key => !['kind','schemaVersion','driverEvents'].includes(key))) throw new Error('Unsupported shared driver-event file');
  assertProfileAdmission({driverEvents:value.driverEvents});
  if (!value.driverEvents || typeof value.driverEvents.enabled !== 'boolean') throw new Error('Shared driver-event settings missing');
  if (Object.keys(value.driverEvents).some(key => !['enabled','axes'].includes(key)) || value.driverEvents.axes.some((axis: object) => Object.keys(axis).some(key => !['axis','stateGlobals','faultGlobals','rehomeGlobal'].includes(key)))) throw new Error('Shared file contains unsupported event settings');
  return value.driverEvents;
}
