import { normalizeMachineUtilities, DEFAULT_MACHINE_UTILITIES, type MachineUtilities } from './machineUtilities';
export type ActionMode = "gcode" | "macro";
import type { DriverFaultSettings } from "./driverFault";
import type { DriverEventSettings } from "./driverEvents";
import type { DriverResetSettings } from "./driverReset";
import { assertCommandShape, assertProfileAdmission } from "./profileAdmission";

import {
  ACTIVE_JOB_STATUSES,
  IDLE_ONLY,
  normalizePolicy,
  type ActionAvailabilityPolicy,
} from "./actionPolicy";

export type CncActionId =
  | "job.start"
  | "job.pause"
  | "job.stop"
  | "spindle.start"
  | "spindle.stop"
  | "coolant.on"
  | "coolant.off"
  | "home.xy"
  | "home.x"
  | "home.y"
  | "home.z"
  | "zero.xy"
  | "zero.x"
  | "zero.y"
  | "zero.z"
  | "zero.a"
  | "return.w0"
  | "probe.wired"
  | "probe.wireless";

export interface ConfiguredAction {
  enabled: boolean;
  mode: ActionMode;
  value: string;
  confirm: boolean;
  policy: ActionAvailabilityPolicy;
}

export interface SpindlePreset {
  id: string;
  label: string;
  rpm: number;
  enabled: boolean;
  mode: ActionMode;
  value: string;
  policy: ActionAvailabilityPolicy;
}

export interface CommandLoggingSettings {
  enabled: boolean;
  endpoint: string;
  apiKey: string;
  timeoutMs: number;
}

export interface SpindleOverrideSettings {
  enabled: boolean;
  mode: ActionMode;
  value: string;
  minRpm: number;
  maxRpm: number;
  stepRpm: number;
  policy: ActionAvailabilityPolicy;
}

export interface VfdFeedbackSettings {
  enabled: boolean;
  connectedGlobal: string;
  runningGlobal: string;
  actualRpmGlobal: string;
  targetRpmGlobal: string;
  faultGlobal: string;
}

export interface ProbeFeedbackSettings {
  primary: "wired" | "wireless";
  wiredIndex: number;
  wirelessIndex: number;
}

export interface CncMachineProfile {
  schemaVersion: 5;
  machineUtilities: MachineUtilities;
  driverFaults: DriverFaultSettings;
  driverEvents: DriverEventSettings;
  driverReset: DriverResetSettings;
  experimentalDriverRecovery: boolean;
  lighting: { enabled: boolean; feedbackPort: number | null; on: ConfiguredAction; off: ConfiguredAction };
  profileName: string;
  axes: Record<"X" | "Y" | "Z" | "A", boolean>;
  actions: Record<CncActionId, ConfiguredAction>;
  spindlePresets: SpindlePreset[];
  spindleOverride: SpindleOverrideSettings;
  vfdFeedback: VfdFeedbackSettings;
  probes: ProbeFeedbackSettings;
  jog: {
    enabled: boolean;
    xyFeed: number;
    xyFeedMin: number;
    xyFeedMax: number;
    xyFeedStep: number;
    zFeed: number;
    zFeedMin: number;
    zFeedMax: number;
    zFeedStep: number;
    aFeed: number;
    aFeedMin: number;
    aFeedMax: number;
    aFeedStep: number;
    xyBaseStep: number;
    zBaseStep: number;
    aBaseStep: number;
    multipliers: number[];
    allowedStatuses: string[];
    requireHomedAxis: boolean;
  };
  logging: CommandLoggingSettings;
}

const policy = (allowedStatuses: string[], requiredHomedAxes: string[] = [], requiresJob = false): ActionAvailabilityPolicy => ({
  allowedStatuses,
  requiredHomedAxes,
  requiresJob,
});
const gcode = (value: string, confirm = false, actionPolicy = policy(IDLE_ONLY)): ConfiguredAction => ({ enabled: true, mode: "gcode", value, confirm, policy: actionPolicy });
const macro = (value: string, confirm = false, actionPolicy = policy(IDLE_ONLY)): ConfiguredAction => ({ enabled: true, mode: "macro", value, confirm, policy: actionPolicy });
const disabledMacro = (actionPolicy = policy(IDLE_ONLY)): ConfiguredAction => ({ enabled: false, mode: "macro", value: "", confirm: false, policy: actionPolicy });

export const DEFAULT_CNC_PROFILE: CncMachineProfile = {
  schemaVersion: 5,
  driverFaults: { enabled: false, freshGlobal: "", heartbeatGlobal: "", maxAgeMs: 3000, axes: [] },
  driverEvents: { enabled: false, axes: [] },
  driverReset: { enabled: false, axes: [], spindleVerification: 'automatic' },
  experimentalDriverRecovery: false,
  machineUtilities: structuredClone(DEFAULT_MACHINE_UTILITIES),
  lighting: { enabled: false, feedbackPort: null, on: disabledMacro(policy(["idle", ...ACTIVE_JOB_STATUSES, "busy", "cancelling"])), off: disabledMacro(policy(["idle", ...ACTIVE_JOB_STATUSES, "busy", "cancelling"])) },
  profileName: "Default CNC",
  axes: { X: true, Y: true, Z: true, A: true },
  actions: {
    "job.start": gcode("M24", true, policy(["idle", "paused"], [], true)),
    "job.pause": gcode("M25", false, policy(["processing", "resuming", "simulating"], [], true)),
    "job.stop": gcode("M0", false, policy(["paused"], [], true)),
    "spindle.start": gcode("M3", true),
    "spindle.stop": gcode("M5", false, policy(["idle", ...ACTIVE_JOB_STATUSES])),
    "coolant.on": disabledMacro(policy(["idle", "processing", "paused"])),
    "coolant.off": disabledMacro(policy(["idle", ...ACTIVE_JOB_STATUSES])),
    "home.xy": gcode("G28 X Y"),
    "home.x": gcode("G28 X"),
    "home.y": gcode("G28 Y"),
    "home.z": gcode("G28 Z"),
    "zero.xy": gcode("G10 L20 P1 X0 Y0", false, policy(IDLE_ONLY, ["X", "Y"])),
    "zero.x": gcode("G10 L20 P1 X0", false, policy(IDLE_ONLY, ["X"])),
    "zero.y": gcode("G10 L20 P1 Y0", false, policy(IDLE_ONLY, ["Y"])),
    "zero.z": gcode("G10 L20 P1 Z0", false, policy(IDLE_ONLY, ["Z"])),
    "zero.a": gcode("G10 L20 P1 A0", false, policy(IDLE_ONLY, ["A"])),
    "return.w0": disabledMacro(policy(IDLE_ONLY, ["X", "Y", "Z"])),
    "probe.wired": disabledMacro(policy(IDLE_ONLY, ["Z"])),
    "probe.wireless": macro("0:/macros/probe-wireless.g", true, policy(IDLE_ONLY, ["Z"])),
  },
  spindlePresets: [
    { id: "6k", label: "6K", rpm: 6000, enabled: true, mode: "gcode", value: "M3 S6000", policy: policy(IDLE_ONLY) },
    { id: "12k", label: "12K", rpm: 12000, enabled: true, mode: "gcode", value: "M3 S12000", policy: policy(IDLE_ONLY) },
    { id: "18k", label: "18K", rpm: 18000, enabled: true, mode: "gcode", value: "M3 S18000", policy: policy(IDLE_ONLY) },
    { id: "24k", label: "24K", rpm: 24000, enabled: true, mode: "gcode", value: "M3 S24000", policy: policy(IDLE_ONLY) },
  ],
  spindleOverride: {
    enabled: true,
    mode: "gcode",
    value: "M3 S{rpm}",
    minRpm: 0,
    maxRpm: 24000,
    stepRpm: 1000,
    policy: policy(["idle", ...ACTIVE_JOB_STATUSES]),
  },
  vfdFeedback: {
    enabled: false,
    connectedGlobal: "vfdConnected",
    runningGlobal: "vfdRunning",
    actualRpmGlobal: "vfdActualRpm",
    targetRpmGlobal: "vfdTargetRpm",
    faultGlobal: "vfdFault",
  },
  probes: { primary: "wired", wiredIndex: 0, wirelessIndex: 1 },
  jog: {
    enabled: true,
    xyFeed: 300,
    xyFeedMin: 100,
    xyFeedMax: 6000,
    xyFeedStep: 100,
    zFeed: 100,
    zFeedMin: 50,
    zFeedMax: 1000,
    zFeedStep: 50,
    aFeed: 300,
    aFeedMin: 100,
    aFeedMax: 3000,
    aFeedStep: 100,
    xyBaseStep: 0.1,
    zBaseStep: 0.01,
    aBaseStep: 1,
    multipliers: [1, 10, 100, 1000],
    allowedStatuses: ["idle"],
    requireHomedAxis: true,
  },
  logging: {
    enabled: false,
    endpoint: "http://127.0.0.1:8091/api/v1/commands",
    apiKey: "",
    timeoutMs: 2000,
  },
};

for (const id of ["home.xy", "home.x", "home.y", "home.z"] as CncActionId[]) DEFAULT_CNC_PROFILE.actions[id].policy.recoveryMode = "homing";
for (const id of ["job.pause", "job.stop", "spindle.stop", "coolant.on", "coolant.off"] as CncActionId[]) DEFAULT_CNC_PROFILE.actions[id].policy.recoveryMode = "stop";
DEFAULT_CNC_PROFILE.lighting.on.policy.recoveryMode = "stop";
DEFAULT_CNC_PROFILE.lighting.off.policy.recoveryMode = "stop";

export function cloneProfile(profile: CncMachineProfile): CncMachineProfile {
  return JSON.parse(JSON.stringify(profile)) as CncMachineProfile;
}

export function blockedProfile(): CncMachineProfile {
  const profile = cloneProfile(DEFAULT_CNC_PROFILE);
  profile.profileName = "INVALID PROFILE â€” commands blocked";
  for (const action of Object.values(profile.actions)) action.enabled = false;
  for (const preset of profile.spindlePresets) preset.enabled = false;
  profile.jog.enabled = false;
  profile.spindleOverride.enabled = false;
  profile.lighting.enabled = false;
  return profile;
}

export function normalizeProfile(value: unknown): CncMachineProfile {
  assertProfileAdmission(value);
  const input = value && typeof value === "object" ? value as Partial<CncMachineProfile> : {};
  const defaults = cloneProfile(DEFAULT_CNC_PROFILE);
  const normalized: CncMachineProfile = {
    ...defaults,
    ...input,
    schemaVersion: 5,
    machineUtilities: normalizeMachineUtilities(input.machineUtilities),
    driverFaults: normalizeDriverFaultSettings(input.driverFaults),
    driverEvents: { ...defaults.driverEvents, ...(input.driverEvents ?? {}) },
    driverReset: { ...defaults.driverReset, ...(input.driverReset ?? {}) },
    lighting: {
      enabled: input.lighting?.enabled ?? defaults.lighting.enabled,
      feedbackPort: input.lighting?.feedbackPort ?? defaults.lighting.feedbackPort,
      on: { ...defaults.lighting.on, ...input.lighting?.on, policy: normalizePolicy(input.lighting?.on?.policy, defaults.lighting.on.policy) },
      off: { ...defaults.lighting.off, ...input.lighting?.off, policy: normalizePolicy(input.lighting?.off?.policy, defaults.lighting.off.policy) },
    },
    axes: { ...defaults.axes, ...(input.axes ?? {}) },
    actions: Object.fromEntries(Object.entries(defaults.actions).map(([id, fallback]) => {
      const incoming = input.actions?.[id as CncActionId];
      const actionPolicy = normalizePolicy(incoming?.policy, fallback.policy);
      // Cancellation requires a completed pause, including older saved profiles.
      if (id === "job.stop") actionPolicy.allowedStatuses = ["paused"];
      return [id, { ...fallback, ...(incoming ?? {}), policy: actionPolicy }];
    })) as Record<CncActionId, ConfiguredAction>,
    spindlePresets: Array.isArray(input.spindlePresets)
      ? input.spindlePresets.map((item, index) => {
          const fallback = defaults.spindlePresets[index]?.policy ?? policy(IDLE_ONLY);
          return { ...item, policy: normalizePolicy(item.policy, fallback) };
        })
      : defaults.spindlePresets,
    spindleOverride: {
      ...defaults.spindleOverride,
      ...(input.spindleOverride ?? {}),
      policy: normalizePolicy(input.spindleOverride?.policy, defaults.spindleOverride.policy),
    },
    vfdFeedback: { ...defaults.vfdFeedback, ...(input.vfdFeedback ?? {}) },
    probes: { ...defaults.probes, ...(input.probes ?? {}) },
    jog: { ...defaults.jog, ...(input.jog ?? {}) },
    logging: { ...defaults.logging, ...(input.logging ?? {}) },
  };
  assertProfileAdmission(normalized);
  return normalized;
}

function normalizeDriverFaultSettings(value: unknown): DriverFaultSettings {
  const input = value as Partial<DriverFaultSettings> | null;
  return {
    enabled: input != null && input.enabled !== false,
    freshGlobal: typeof input?.freshGlobal === "string" ? input.freshGlobal : "",
    heartbeatGlobal: typeof input?.heartbeatGlobal === "string" ? input.heartbeatGlobal : "",
    maxAgeMs: input?.maxAgeMs ?? 3000,
    axes: Array.isArray(input?.axes) ? input.axes.filter(item => item && typeof item.axis === "string").map(item => ({
      axis: item.axis.toUpperCase(), rehomeGlobal: typeof item.rehomeGlobal === "string" ? item.rehomeGlobal : "",
      drivers: Array.isArray(item.drivers) ? item.drivers.map(driver => ({
        board: driver?.board ?? -1, driver: driver?.driver ?? -1,
        latchedGlobal: typeof driver?.latchedGlobal === "string" ? driver.latchedGlobal : "",
      })) : [],
    })) : [],
  };
}

export function resolveActionCode(action: Pick<ConfiguredAction, "mode" | "value">): string {
  assertCommandShape({ ...action, enabled: true });
  const value = action.value.trim();
  if (!value) throw new Error("The configured CNC action is empty");
  if (action.mode === "gcode") return value;
  return `M98 P"${value.replace(/"/g, '""')}"`;
}

export function resolveSpindleOverrideCode(settings: SpindleOverrideSettings, rpm: number): string {
  assertCommandShape(settings, "spindleOverride", true);
  if (!Number.isFinite(rpm) || /e/i.test(String(rpm)) || rpm < settings.minRpm || rpm > settings.maxRpm) throw new Error("Spindle RPM must be finite, within configured limits and representable without exponent notation");
  const value = settings.value.trim();
  if (!value) throw new Error("The configured spindle override is empty");
  if (settings.mode === "macro") return `M98 P"${value.replace(/"/g, '""')}" S${rpm}`;
  if (!value.includes("{rpm}")) throw new Error("Spindle override G-code must contain {rpm}");
  return value.replaceAll("{rpm}", String(rpm));
}
