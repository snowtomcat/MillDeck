// ModelDictionary is a Map in DWC 3.7; plain records/arrays support offline copies.
export function globalValue(model: unknown, name: string): unknown {
  const globals = (model as { global?: unknown })?.global;
  if (globals instanceof Map) return globals.get(name);
  if (Array.isArray(globals)) {
    const item = globals.find((entry) => entry && typeof entry === "object" && entry.name === name);
    return item?.value;
  }
  return globals && typeof globals === "object" ? (globals as Record<string, unknown>)[name] : undefined;
}

export function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function boolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : value === 0 ? false : value === 1 ? true : null;
}

export interface VfdReading {
  connected: boolean | null;
  running: boolean | null;
  actualRpm: number | null;
  fault: number | null;
}

export function vfdState(value: VfdReading): string {
  if (value.connected === false) return "COMM FAULT";
  if (value.fault !== null && value.fault !== 0) return "FAULT";
  if (value.connected !== true || value.running === null || value.fault === null || value.actualRpm === null) return "UNKNOWN";
  return value.running ? "RUNNING" : "STOPPED";
}

export function jobProgress(position: unknown, size: unknown): number | null {
  const offset = numeric(position), length = numeric(size);
  return offset !== null && length !== null && length > 0 && offset >= 0
    ? Math.min(100, offset / length * 100) : null;
}

// DSF can resolve sendCode with an Error: reply instead of rejecting the promise.
export function assertSuccessfulReply(reply: unknown): string {
  if (typeof reply !== "string") throw new Error("DWC returned an invalid command reply; verify controller state before retrying");
  if (/^\s*Error:/im.test(reply)) throw new Error(reply.trim());
  return reply;
}
