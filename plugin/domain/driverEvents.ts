import { boolean, globalValue } from "./modelFeedback";
export interface DriverEventMapping { axis: string; stateGlobals: string[]; faultGlobals: string[]; rehomeGlobal: string }
export interface DriverEventSettings { enabled: boolean; axes: DriverEventMapping[] }
const builtInDriverEvents: DriverEventSettings = {
  enabled: true,
  axes: [
    { axis: "X", stateGlobals: ["driverXState"], faultGlobals: ["driverXFault"], rehomeGlobal: "rehomeXRequired" },
    { axis: "Y", stateGlobals: ["driverY1State", "driverY2State"], faultGlobals: ["driverY1Fault", "driverY2Fault"], rehomeGlobal: "rehomeYRequired" },
    { axis: "Z", stateGlobals: ["driverZState"], faultGlobals: ["driverZFault"], rehomeGlobal: "rehomeZRequired" },
    { axis: "A", stateGlobals: ["driverAState"], faultGlobals: ["driverAFault"], rehomeGlobal: "rehomeARequired" },
  ],
};

export function standardDriverFeedback(axis: string, count: number): DriverEventMapping | undefined {
  const mapping = builtInDriverEvents.axes.find(item => item.axis === axis);
  if (!mapping || (axis === 'Y' ? count !== 1 && count !== 2 : count !== 1)) return undefined;
  return {
    ...mapping,
    stateGlobals: mapping.stateGlobals.slice(0, count),
    faultGlobals: mapping.faultGlobals.slice(0, count),
  };
}

export function readBuiltInDriverEvents(model: unknown, connected: boolean) {
  return readDriverEvents(builtInDriverEvents, model, connected);
}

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
