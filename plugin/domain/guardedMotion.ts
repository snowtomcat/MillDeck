import { evaluateActionAvailability, type ActionAvailabilityPolicy, type MachineAvailabilitySnapshot } from "./actionPolicy";
import type { ConfiguredAction } from "./machineProfile";

export type GuardedMotionId = "probe.wired" | "probe.wireless" | "return.w0" | "park";
export function guardedMotionPolicy(id: GuardedMotionId, policy: ActionAvailabilityPolicy): ActionAvailabilityPolicy {
  return {
    ...policy, allowedStatuses: policy.allowedStatuses.filter(value => value.toLowerCase() === "idle"),
    requiredHomedAxes: [...new Set([...policy.requiredHomedAxes, ...(id === "return.w0" ? ["X", "Y", "Z"] : id === "park" ? [] : ["Z"])])],
    recoveryMode: "normal",
  };
}
export function guardedMotionAvailability(id: GuardedMotionId, action: ConfiguredAction,
  snapshot: MachineAvailabilitySnapshot, spindle: { state: string; rpm: number | null }) {
  const availability = evaluateActionAvailability(action.enabled, guardedMotionPolicy(id, action.policy), snapshot);
  if (!availability.available) return availability;
  if (id === "probe.wired" && action.mode !== "macro") {
    return { available: false, reason: "Configure the reviewed wired-probe macro; direct probing G-code is blocked" };
  }
  if (!["STOPPED", "OFF"].includes(spindle.state.toUpperCase()) || spindle.rpm !== 0) {
    return { available: false, reason: "A known stopped spindle (0 RPM) is required" };
  }
  if (id === "park" && action.mode !== "macro") {
    return { available: false, reason: "Configure a reviewed parking macro" };
  }
  if (id === "return.w0" && action.mode !== "macro") {
    return { available: false, reason: "Return W0 requires a reviewed clearance + active-work-XY-zero macro. Legacy machine Z0 is blocked." };
  }
  return { available: true, reason: null };
}
