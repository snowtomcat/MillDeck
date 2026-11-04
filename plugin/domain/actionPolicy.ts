import { faultAdmission, type DriverFaultState } from "./driverFault";

export interface ActionAvailabilityPolicy {
  allowedStatuses: string[];
  requiredHomedAxes: string[];
  requiresJob: boolean;
  recoveryMode?: "normal" | "homing" | "stop";
}

export interface MachineAvailabilitySnapshot {
  connected: boolean;
  status: string;
  homedAxes: string[];
  jobLoaded: boolean;
  driverFaults?: DriverFaultState;
  driverEvents?: Array<{ axis: string; state: string }>;
  resetting?: boolean;
}

export interface ActionAvailability {
  available: boolean;
  reason: string | null;
}

export const IDLE_ONLY = ["idle"];
const KNOWN_STATUSES = new Set(["idle", "processing", "paused", "pausing", "resuming", "simulating", "cancelling", "changingtool", "busy", "halted", "starting", "updating", "off"]);
export const ACTIVE_JOB_STATUSES = ["processing", "paused", "pausing", "resuming", "simulating", "changingTool"];
export const FEED_OVERRIDE_POLICY: ActionAvailabilityPolicy = {
  allowedStatuses: ["idle", ...ACTIVE_JOB_STATUSES],
  requiredHomedAxes: [],
  requiresJob: false,
};
export const SPINDLE_OVERRIDE_POLICY: ActionAvailabilityPolicy = {
  allowedStatuses: ["idle", "processing", "paused", "pausing", "resuming"],
  requiredHomedAxes: [],
  requiresJob: false,
};

export function normalizeMachineStatus(status: string | null | undefined): string {
  return String(status ?? "unknown").toLowerCase().replace(/[\s_-]+/g, "");
}

export function normalizePolicy(
  value: Partial<ActionAvailabilityPolicy> | null | undefined,
  fallback: ActionAvailabilityPolicy,
): ActionAvailabilityPolicy {
  return {
    allowedStatuses: Array.isArray(value?.allowedStatuses) ? value.allowedStatuses.map(String) : [...fallback.allowedStatuses],
    requiredHomedAxes: Array.isArray(value?.requiredHomedAxes)
      ? value.requiredHomedAxes.map((axis) => String(axis).toUpperCase())
      : [...fallback.requiredHomedAxes],
    requiresJob: typeof value?.requiresJob === "boolean" ? value.requiresJob : fallback.requiresJob,
    // Recovery exceptions belong to the control, not imported policy JSON.
    ...(fallback.recoveryMode ? { recoveryMode: fallback.recoveryMode } : {}),
  };
}

export function evaluateActionAvailability(
  enabled: boolean,
  policy: ActionAvailabilityPolicy,
  machine: MachineAvailabilitySnapshot,
): ActionAvailability {
  if (!enabled) return { available: false, reason: "Disabled in the CNC profile" };
  if (!machine.connected) return { available: false, reason: "DWC is disconnected" };
  if (machine.resetting && policy.recoveryMode !== 'stop') return { available: false, reason: 'Driver reset pending' };
  const events = machine.driverEvents ?? [];
  if (policy.recoveryMode !== 'stop' && (events.some(item => item.state === 'FAULT') || (policy.recoveryMode !== 'homing' && events.some(item => item.state === 'REHOME')))) return { available: false, reason: 'Driver fault or rehoming required' };

  const currentStatus = normalizeMachineStatus(machine.status);
  const allowedStatuses = policy.allowedStatuses.map(normalizeMachineStatus);
  if (!KNOWN_STATUSES.has(currentStatus) || !allowedStatuses.includes(currentStatus)) {
    return { available: false, reason: `Unavailable while machine state is ${machine.status || "unknown"}` };
  }

  if (policy.requiresJob && !machine.jobLoaded) {
    return { available: false, reason: "No job file is loaded" };
  }

  const homed = new Set(machine.homedAxes.map((axis) => axis.toUpperCase()));
  const faultReason = faultAdmission(machine.driverFaults, policy.recoveryMode);
  if (faultReason) return { available: false, reason: faultReason };
  const missing = policy.requiredHomedAxes.filter((axis) => !homed.has(axis.toUpperCase()));
  if (missing.length > 0) {
    return { available: false, reason: `Home ${missing.join(", ")} before using this control` };
  }

  return { available: true, reason: null };
}
