import { boolean, globalValue } from "./modelFeedback";
export interface DriverEventMapping { axis: string; stateGlobals: string[]; faultGlobals: string[]; rehomeGlobal: string }
export interface DriverEventSettings { enabled: boolean; axes: DriverEventMapping[] }
export function readDriverEvents(settings: DriverEventSettings, model: unknown, connected: boolean) {
  if (!settings.enabled) return [];
  return settings.axes.map(mapping => {
    const states = mapping.stateGlobals.map(name => connected ? globalValue(model, name) : null);
    const faults = mapping.faultGlobals.map(name => connected ? boolean(globalValue(model, name)) : null);
    const rehome = connected ? boolean(globalValue(model, mapping.rehomeGlobal)) : null;
    const state = faults.some(value => value === true) || states.some(value => value === "FAULT") ? "FAULT"
      : rehome === true ? "REHOME"
      : states.length > 0 && faults.length > 0 && states.every(value => value === "OK") && faults.every(value => value === false) && rehome === false ? "REPORTED_OK" : "UNKNOWN";
    return { axis: mapping.axis, state };
  });
}
