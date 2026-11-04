import { boolean, globalValue, numeric } from "./modelFeedback";
import { validateFaultMapping } from "./profileAdmission";

export interface DriverMapping { board: number; driver: number; latchedGlobal: string }
export interface FaultAxisMapping { axis: string; drivers: DriverMapping[]; rehomeGlobal: string }
export interface DriverFaultSettings { enabled: boolean; freshGlobal: string; heartbeatGlobal: string; maxAgeMs: number; axes: FaultAxisMapping[] }
export interface FaultAxisState {
  axis: string;
  physical: "OK" | "FAULT" | "UNKNOWN";
  latched: boolean | null;
  position: "TRUSTED" | "REHOME" | "UNKNOWN";
}
export interface DriverFaultState { enabled: boolean; axes: FaultAxisState[]; reason?: string }

interface HeartbeatObservation { counter: number; changedAt: number; confirmed: boolean }
const observations = new WeakMap<object, Map<string, HeartbeatObservation>>();

function heartbeatReason(settings: DriverFaultSettings, model: object, connected: boolean, now: number): string | null {
  let history = observations.get(model);
  if (!history) { history = new Map(); observations.set(model, history); }
  const key = JSON.stringify(settings);
  const counter = numeric(globalValue(model, settings.heartbeatGlobal));
  if (!connected || boolean(globalValue(model, settings.freshGlobal)) !== true || counter === null || !Number.isSafeInteger(counter) || counter < 0 || !Number.isFinite(now)) {
    history.delete(key);
    return connected ? "Driver feedback invalid or heartbeat unavailable" : "Driver feedback disconnected";
  }
  const previous = history.get(key);
  if (!previous || now < previous.changedAt || counter < previous.counter) {
    history.clear(); history.set(key, { counter, changedAt: now, confirmed: false });
    return "Waiting for driver heartbeat advance";
  }
  if (counter > previous.counter) {
    // An advance discovered after TTL may have happened before suspension or a
    // missed disconnect. Observe one further advance before trusting it again.
    const expired = now - previous.changedAt >= settings.maxAgeMs;
    previous.counter = counter; previous.changedAt = now; previous.confirmed = true;
    if (expired) { previous.confirmed = false; return "Waiting for driver heartbeat advance after expired observation"; }
  }
  if (!previous.confirmed) return "Waiting for driver heartbeat advance";
  return now - previous.changedAt >= settings.maxAgeMs ? "Driver feedback STALE (heartbeat TTL)" : null;
}

export function readDriverFaults(settings: DriverFaultSettings, model: unknown, connected: boolean, now = performance.now()): DriverFaultState {
  if (!settings.enabled) return { enabled: false, axes: [] };
  const mappingError = validateFaultMapping(settings);
  if (mappingError) return { enabled: true, axes: [], reason: mappingError };
  const reason = model && typeof model === "object" ? heartbeatReason(settings, model, connected, now) : "Driver model unavailable";
  const source = model as { boards?: Array<{ drivers?: Array<{ status?: unknown } | null> } | null> };
  // Explicit producer validity. Transport connectivity alone cannot certify fresh feedback.
  const fresh = reason === null;
  const axes = settings.axes.map(mapping => {
    const statuses = mapping.drivers.map(item => {
      const value = fresh && Number.isInteger(item.board) && item.board >= 0 && Number.isInteger(item.driver) && item.driver >= 0
        ? numeric(source?.boards?.[item.board]?.drivers?.[item.driver]?.status) : null;
      return value !== null && Number.isInteger(value) && value >= 0 ? value : null;
    });
    // Conservative nonzero classification, without private hardware bit masks.
    const physical = statuses.some(value => value !== null && value !== 0) ? "FAULT"
      : statuses.length > 0 && statuses.every(value => value === 0) ? "OK" : "UNKNOWN";
    const latches = mapping.drivers.map(item => fresh ? boolean(globalValue(model, item.latchedGlobal)) : null);
    const latched = latches.some(value => value === true) ? true
      : latches.length > 0 && latches.every(value => value === false) ? false : null;
    const rehome = fresh ? boolean(globalValue(model, mapping.rehomeGlobal)) : null;
    const position = physical === "FAULT" || latched === true || rehome === true ? "REHOME"
      : physical === "OK" && latched === false && rehome === false ? "TRUSTED" : "UNKNOWN";
    return { axis: mapping.axis.toUpperCase(), physical, latched, position } as FaultAxisState;
  });
  return { enabled: true, axes, ...(reason ? { reason } : {}) };
}

export function faultAdmission(state: DriverFaultState | undefined, mode: "normal" | "homing" | "stop" = "normal"): string | null {
  if (!state?.enabled || mode === "stop") return null;
  if (state.reason) return state.reason;
  if (state.axes.length === 0) return "Driver monitoring has no reviewed axis mapping";
  for (const item of state.axes) {
    if (item.physical !== "OK") return `${item.axis} driver ${item.physical}`;
    if (item.latched !== false) return `${item.axis} fault latch ${item.latched === true ? "ACTIVE" : "UNKNOWN"}`;
    if (item.position === "UNKNOWN") return `${item.axis} position trust UNKNOWN`;
    if (mode !== "homing" && item.position !== "TRUSTED") return `${item.axis} re-homing required`;
  }
  return null;
}
