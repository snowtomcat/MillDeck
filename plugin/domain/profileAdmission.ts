import { driverId, parseDriverId } from './driverDiscovery';
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const globalName = (value: unknown) => typeof value === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);

export function validateFaultMapping(value: unknown, enabledAxes?: string[]): string | null {
  if (!record(value) || typeof value.enabled !== "boolean") return "Driver monitoring must have an explicit Boolean enabled value";
  if (!Array.isArray(value.axes)) return "Driver monitoring axes must be an array";
  if (value.enabled && (!globalName(value.freshGlobal) || value.axes.length === 0)) return "Driver monitoring requires a validity global and axis mappings";
  if (value.enabled && (!globalName(value.heartbeatGlobal) || value.heartbeatGlobal === value.freshGlobal || !Number.isSafeInteger(value.maxAgeMs) || Number(value.maxAgeMs) < 250 || Number(value.maxAgeMs) > 60000)) return "Driver monitoring requires a distinct heartbeat global and TTL of 250..60000 ms";
  const axes = new Set<string>();
  const drivers = new Set<string>();
  const globals = new Set<string>();
  if (value.enabled) globals.add(String(value.freshGlobal));
  if (value.enabled) globals.add(String(value.heartbeatGlobal));
  for (const item of value.axes) {
    if (!record(item) || typeof item.axis !== "string" || !["X", "Y", "Z", "A"].includes(item.axis.toUpperCase())) return "Unsupported monitored axis";
    const axis = item.axis.toUpperCase();
    if (axes.has(axis)) return `Duplicate monitored axis ${axis}`;
    axes.add(axis);
    if (!globalName(item.rehomeGlobal) || globals.has(String(item.rehomeGlobal))) return `${axis} requires a distinct rehome global`;
    globals.add(String(item.rehomeGlobal));
    if (!Array.isArray(item.drivers) || item.drivers.length === 0) return `${axis} requires physical drivers`;
    for (const driver of item.drivers) {
      if (!record(driver) || !Number.isSafeInteger(driver.board) || Number(driver.board) < 0 || !Number.isSafeInteger(driver.driver) || Number(driver.driver) < 0) return `${axis} has an invalid board/driver index`;
      const key = `${driver.board}:${driver.driver}`;
      if (drivers.has(key)) return `Duplicate physical driver ${key}`;
      drivers.add(key);
      if (!globalName(driver.latchedGlobal) || globals.has(String(driver.latchedGlobal))) return `${axis} requires distinct driver latch globals`;
      globals.add(String(driver.latchedGlobal));
    }
  }
  if (value.enabled && enabledAxes) {
    const missing = enabledAxes.filter(axis => !axes.has(axis));
    if (missing.length) return `Driver monitoring does not cover enabled axes: ${missing.join(", ")}`;
  }
  return null;
}

export function assertProfileAdmission(value: unknown): void {
  if (value == null) return; // Initial empty cache is a supported default.
  if (!record(value)) throw new Error("CNC profile must be a JSON object");
  if (value.schemaVersion !== undefined && (![1, 2, 3, 4, 5].includes(Number(value.schemaVersion)) || typeof value.schemaVersion !== "number")) throw new Error("Unsupported CNC profile schema; no downgrade was performed");
  if (value.axes !== undefined && (!record(value.axes) || Object.entries(value.axes).some(([axis, enabled]) => !["X", "Y", "Z", "A"].includes(axis) || typeof enabled !== "boolean"))) throw new Error("Profile axes must be X/Y/Z/A Boolean values");
  if (value.driverFaults !== undefined) {
    const enabledAxes = ["X", "Y", "Z", "A"].filter(axis => !record(value.axes) || value.axes[axis] !== false);
    const error = validateFaultMapping(value.driverFaults, enabledAxes);
    if (error) throw new Error(error);
  }
  validateProfileFields(value);
}

function fail(path: string, requirement: string): never { throw new Error(`${path}: ${requirement}`); }
function object(value: unknown, path: string): Record<string, unknown> {
  if (!record(value)) fail(path, "must be an object");
  return value;
}
function bools(value: Record<string, unknown>, keys: string[], path: string) {
  for (const key of keys) if (value[key] !== undefined && typeof value[key] !== "boolean") fail(`${path}.${key}`, "must be Boolean");
}
function number(value: unknown, path: string, minimum = 0, positive = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || value >= 1e21 || value < minimum || (positive && value === 0)) fail(path, positive ? "must be finite, positive and below 1e21" : `must be finite, >= ${minimum} and below 1e21`);
}
function text(value: unknown, path: string) {
  if (typeof value !== "string" || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) fail(path, "must be text without control characters");
}
const statuses = new Set(["idle", "processing", "paused", "pausing", "resuming", "simulating", "cancelling", "changingtool", "busy", "halted", "starting", "updating", "off"]);
function strings(value: unknown, path: string, allowed: Set<string>, transform = (s: string) => s) {
  if (!Array.isArray(value) || value.some(item => typeof item !== "string" || !allowed.has(transform(item)))) fail(path, "must be an array of supported values (empty means deny-all)");
  if (new Set(value.map(transform)).size !== value.length) fail(path, "must not contain duplicates");
}
function policy(value: unknown, path: string) {
  const item = object(value, path);
  bools(item, ["requiresJob"], path);
  if (item.allowedStatuses !== undefined) strings(item.allowedStatuses, `${path}.allowedStatuses`, statuses, s => s.toLowerCase().replace(/[\s_-]+/g, ""));
  if (item.requiredHomedAxes !== undefined) strings(item.requiredHomedAxes, `${path}.requiredHomedAxes`, new Set(["X", "Y", "Z", "A"]), s => s.toUpperCase());
  // recoveryMode remains control-owned and is ignored by normalization.
}
export function assertCommandShape(value: unknown, path = "command", override = false) {
  const item = object(value, path);
  bools(item, ["enabled", "confirm"], path);
  if (item.mode !== undefined && item.mode !== "gcode" && item.mode !== "macro") fail(`${path}.mode`, "must be gcode or macro");
  if (item.value !== undefined) {
    text(item.value, `${path}.value`);
    const code = item.value as string;
    if (item.enabled === true && !code.trim()) fail(`${path}.value`, "enabled commands must not be empty");
    if (item.mode === "macro" && /[\r\n\t"]/.test(code)) fail(`${path}.value`, "macro paths must not contain quotes or line breaks");
    if (item.mode === "gcode" && /[{}]/.test(override ? code.replaceAll("{rpm}", "") : code)) fail(`${path}.value`, "contains an unsupported template placeholder");
    if (override && item.enabled === true && item.mode === "gcode" && !code.includes("{rpm}")) fail(`${path}.value`, "spindle override requires {rpm}");
  }
  if (item.policy !== undefined) policy(item.policy, `${path}.policy`);
}
function range(value: Record<string, unknown>, current: string | null, min: string, max: string, step: string, path: string, allowZero = false) {
  for (const key of [current, min, max, step]) if (key && value[key] !== undefined) {
    number(value[key], `${path}.${key}`, 0, key === step || !allowZero);
    if (/e/i.test(String(value[key]))) fail(`${path}.${key}`, "must be representable without exponent notation");
  }
  if (typeof value[min] === "number" && typeof value[max] === "number" && value[min] > value[max]) fail(path, `${min} must not exceed ${max}`);
  if (current && typeof value[current] === "number" && ((typeof value[min] === "number" && value[current] < value[min]) || (typeof value[max] === "number" && value[current] > value[max]))) fail(`${path}.${current}`, "must be within configured limits");
}
function validateProfileFields(value: Record<string, unknown>) {
  bools(value, ["experimentalDriverRecovery"], "profile");
  if (value.driverReset !== undefined) {
    const item = object(value.driverReset, 'driverReset'); bools(item, ['enabled'], 'driverReset');
    if (item.spindleVerification !== undefined && item.spindleVerification !== 'automatic' && item.spindleVerification !== 'operator') fail('driverReset.spindleVerification', 'must be automatic or operator');
    if (!Array.isArray(item.axes) || (item.enabled && item.axes.length === 0)) fail('driverReset.axes', 'requires reviewed axis bindings');
    const axes = new Set(), drivers = new Set();
    for (const source of item.axes as unknown[]) {
      const binding = object(source, 'driverReset.axes');
      if (!['X', 'Y', 'Z', 'A'].includes(String(binding.axis)) || axes.has(binding.axis)) fail('driverReset.axis', 'requires unique X/Y/Z/A axes');
      axes.add(binding.axis); bools(binding, ['enabled'], 'driverReset.binding');
      let targets: string[];
      if (binding.driverIds !== undefined) {
        if (binding.board !== undefined || binding.drivers !== undefined || !Array.isArray(binding.driverIds) || !binding.driverIds.length) {
          fail('driverReset.driverIds', 'requires complete discovered driver identifiers');
        }
        targets = (binding.driverIds as unknown[]).map(value => {
          const id = parseDriverId(value);
          if (!id || driverId(id) !== value) throw new Error('driverReset.driverIds: invalid controller driver identifier');
          return driverId(id);
        });
      } else {
        if (!Number.isSafeInteger(binding.board) || Number(binding.board) < 0 || Number(binding.board) > 255) fail('driverReset.board', 'invalid board');
        if (!Array.isArray(binding.drivers) || binding.drivers.length !== (binding.axis === 'Y' ? 2 : 1)) fail('driverReset.drivers', 'legacy Y requires both gantry drivers; X/Z/A require one');
        targets = (binding.drivers as unknown[]).map(driver => {
          if (!Number.isSafeInteger(driver) || Number(driver) < 0 || Number(driver) > 255) fail('driverReset.drivers', 'requires valid physical driver indexes');
          return `legacy:${binding.board}:${driver}`;
        });
      }
      for (const target of targets) {
        if (drivers.has(target)) fail('driverReset.drivers', 'requires distinct physical driver identifiers');
        drivers.add(target);
      }
      if (binding.feedback !== undefined) {
        const feedback = object(binding.feedback, 'driverReset.feedback');
        if (feedback.axis !== binding.axis) fail('driverReset.feedback.axis', 'must match the reset axis');
        const names = [feedback.rehomeGlobal];
        for (const key of ['stateGlobals', 'faultGlobals']) {
          const globals = feedback[key];
          if (!Array.isArray(globals) || globals.length !== targets.length) fail(`driverReset.feedback.${key}`, 'requires one global per bound driver');
          names.push(...globals as unknown[]);
        }
        if (!names.every(globalName) || new Set(names).size !== names.length) fail('driverReset.feedback', 'requires distinct global identifiers');
      }
      if (typeof binding.macro !== 'string' || !/^0:\/macros\/[A-Za-z0-9_ /.-]+\.g$/i.test(binding.macro) || binding.macro.includes('..')) fail('driverReset.macro', 'requires a reviewed macro path without quotes or traversal');
    }
  }
  if (value.lighting !== undefined) {
    const item = object(value.lighting, "lighting"); bools(item, ["enabled"], "lighting");
    if (item.feedbackPort !== undefined && item.feedbackPort !== null && (!Number.isSafeInteger(item.feedbackPort) || Number(item.feedbackPort) < 0 || Number(item.feedbackPort) > 255)) fail("lighting.feedbackPort", "must be null or an integer port 0..255");
    for (const key of ["on", "off"]) if (item[key] !== undefined) assertCommandShape(item[key], `lighting.${key}`);
  }
  if (value.driverEvents !== undefined) {
    const item = object(value.driverEvents, "driverEvents"); bools(item, ["enabled"], "driverEvents");
    if (!Array.isArray(item.axes) || (item.enabled && item.axes.length === 0)) fail("driverEvents.axes", "requires axis mappings");
    const axes = new Set(), names = new Set();
    for (const source of item.axes as unknown[]) {
      const mapping = object(source, "driverEvents.axes");
      if (!["X", "Y", "Z", "A"].includes(String(mapping.axis)) || axes.has(mapping.axis)) fail("driverEvents.axis", "requires unique X/Y/Z/A axes");
      axes.add(mapping.axis);
      for (const key of ["stateGlobals", "faultGlobals"]) {
        if (!Array.isArray(mapping[key]) || (mapping[key] as unknown[]).length === 0) fail(`driverEvents.${key}`, "requires global identifiers");
        for (const name of mapping[key] as unknown[]) { if (!globalName(name) || names.has(name)) fail(`driverEvents.${key}`, "requires distinct global identifiers"); names.add(name); }
      }
      if (!globalName(mapping.rehomeGlobal) || names.has(mapping.rehomeGlobal)) fail("driverEvents.rehomeGlobal", "requires a distinct global identifier");
      names.add(mapping.rehomeGlobal);
    }
  }
  if (value.profileName !== undefined) { text(value.profileName, "profileName"); if (!(value.profileName as string).trim()) fail("profileName", "must not be empty"); }
  if (value.actions !== undefined) {
    const actions = object(value.actions, "actions");
    const ids = new Set(["job.start", "job.pause", "job.stop", "spindle.start", "spindle.stop", "coolant.on", "coolant.off", "home.xy", "home.x", "home.y", "home.z", "zero.xy", "zero.x", "zero.y", "zero.z", "zero.a", "return.w0", "probe.wired", "probe.wireless"]);
    for (const [id, action] of Object.entries(actions)) { if (!ids.has(id)) fail(`actions.${id}`, "unknown action"); assertCommandShape(action, `actions.${id}`); }
  }
  if (value.spindlePresets !== undefined) {
    if (!Array.isArray(value.spindlePresets)) fail("spindlePresets", "must be an array");
    const ids = new Set();
    value.spindlePresets.forEach((preset, index) => {
      const path = `spindlePresets[${index}]`, item = object(preset, path);
      assertCommandShape(item, path);
      if (typeof item.enabled !== "boolean" || !["gcode", "macro"].includes(String(item.mode)) || typeof item.value !== "string") fail(path, "requires enabled, mode and value");
      for (const key of ["id", "label"]) { text(item[key], `${path}.${key}`); if (!(item[key] as string).trim()) fail(`${path}.${key}`, "must not be empty"); }
      if (ids.has(item.id)) fail(`${path}.id`, "duplicate preset ID"); ids.add(item.id);
      number(item.rpm, `${path}.rpm`, 0, true);
      if (/e/i.test(String(item.rpm))) fail(`${path}.rpm`, "must be representable without exponent notation");
    });
  }
  if (value.spindleOverride !== undefined) {
    const item = object(value.spindleOverride, "spindleOverride"); assertCommandShape(item, "spindleOverride", true);
    range(item, null, "minRpm", "maxRpm", "stepRpm", "spindleOverride", true);
  }
  if (value.jog !== undefined) {
    const item = object(value.jog, "jog"); bools(item, ["enabled", "requireHomedAxis"], "jog");
    for (const axis of ["xy", "z", "a"]) {
      range(item, `${axis}Feed`, `${axis}FeedMin`, `${axis}FeedMax`, `${axis}FeedStep`, "jog");
      if (item[`${axis}BaseStep`] !== undefined) number(item[`${axis}BaseStep`], `jog.${axis}BaseStep`, 0, true);
    }
    if (item.allowedStatuses !== undefined) strings(item.allowedStatuses, "jog.allowedStatuses", statuses, s => s.toLowerCase().replace(/[\s_-]+/g, ""));
    if (item.multipliers !== undefined) {
      if (!Array.isArray(item.multipliers) || item.multipliers.length === 0) fail("jog.multipliers", "requires positive multipliers");
      item.multipliers.forEach((multiplier, index) => {
        number(multiplier, `jog.multipliers[${index}]`, 0, true);
        for (const axis of ["xy", "z", "a"]) if (typeof item[`${axis}BaseStep`] === "number") {
          const distance = Number(item[`${axis}BaseStep`]) * multiplier;
          if (!Number.isFinite(distance) || distance < 0.001 || distance >= 1e21) fail(`jog.${axis}BaseStep`, "all multiplied steps must be representable to 0.001 without exponent notation");
        }
      });
      if (new Set(item.multipliers).size !== item.multipliers.length) fail("jog.multipliers", "duplicate multiplier");
    }
  }
  if (value.probes !== undefined) {
    const item = object(value.probes, "probes");
    if (item.primary !== undefined && !["wired", "wireless"].includes(String(item.primary))) fail("probes.primary", "must be wired or wireless");
    for (const key of ["wiredIndex", "wirelessIndex"]) if (item[key] !== undefined && (!Number.isSafeInteger(item[key]) || Number(item[key]) < 0)) fail(`probes.${key}`, "must be a nonnegative integer");
  }
  if (value.vfdFeedback !== undefined) {
    const item = object(value.vfdFeedback, "vfdFeedback"); bools(item, ["enabled"], "vfdFeedback");
    for (const key of ["connectedGlobal", "runningGlobal", "actualRpmGlobal", "targetRpmGlobal", "faultGlobal"]) if (item[key] !== undefined && !globalName(item[key])) fail(`vfdFeedback.${key}`, "requires a global identifier");
  }
  if (value.logging !== undefined) {
    const item = object(value.logging, "logging"); bools(item, ["enabled"], "logging");
    if (item.apiKey !== undefined) text(item.apiKey, "logging.apiKey");
    if (item.timeoutMs !== undefined && (!Number.isSafeInteger(item.timeoutMs) || Number(item.timeoutMs) < 100 || Number(item.timeoutMs) > 60000)) fail("logging.timeoutMs", "must be an integer 100..60000 ms");
    if (item.endpoint !== undefined) {
      try { const url = new URL(String(item.endpoint)); if (typeof item.endpoint !== "string" || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) fail("logging.endpoint", "requires HTTP(S) without embedded credentials or fragment"); }
      catch { fail("logging.endpoint", "requires HTTP(S) without embedded credentials or fragment"); }
    }
  }
}
