import { cloneProfile, normalizeProfile, type CncMachineProfile, type CncActionId } from "./machineProfile";

// Machine-specific bindings are staged explicitly; never replace unrelated
// spindle, driver, return, logging or zero settings with generic defaults.
export function applyControlsPatch(current: CncMachineProfile, source: unknown): CncMachineProfile {
  const patch = source as { kind?: string; schemaVersion?: number; actions?: Record<string, unknown>; jog?: Record<string, unknown>; lighting?: CncMachineProfile['lighting']; driverEvents?: CncMachineProfile['driverEvents']; driverReset?: CncMachineProfile['driverReset'] };
  if (!patch || patch.kind !== "dwccnc-controls-patch" || patch.schemaVersion !== 1 || Object.keys(patch).some(key => !["kind", "schemaVersion", "actions", "jog", "lighting", "driverEvents", "driverReset"].includes(key))) throw new Error("Unsupported controls patch");
  const next = cloneProfile(current);
  if (patch.lighting !== undefined) next.lighting = patch.lighting;
  if (patch.driverEvents !== undefined) next.driverEvents = patch.driverEvents;
  if (patch.driverReset !== undefined) next.driverReset = patch.driverReset;
  for (const [id, action] of Object.entries(patch.actions ?? {})) {
    if (!["probe.wired", "probe.wireless", "coolant.on", "coolant.off"].includes(id)) throw new Error(`Patch cannot replace ${id}`);
    if (!action || typeof action !== "object" || Array.isArray(action)) throw new Error("Invalid patched action");
    next.actions[id as CncActionId] = { ...next.actions[id as CncActionId], ...action };
  }
  for (const [key, value] of Object.entries(patch.jog ?? {})) {
    if (!["xyFeed", "zFeed", "xyFeedMax", "zFeedMax"].includes(key)) throw new Error(`Patch cannot replace jog.${key}`);
    (next.jog as unknown as Record<string, unknown>)[key] = value;
  }
  return normalizeProfile(next);
}
