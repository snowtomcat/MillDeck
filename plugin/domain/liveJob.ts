// Exact byte offsets belong to the controller file, never a same-name local preview.
export function indexJobBytes(bytes: Uint8Array) {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  if (text.includes("\0")) throw new Error("Unsupported binary job file");
  const starts = [0];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 13) { if (bytes[i + 1] === 10) i++; starts.push(i + 1); }
    else if (bytes[i] === 10) starts.push(i + 1);
  }
  if (starts.length > 1 && starts.at(-1) === bytes.length) starts.pop();
  const lines = text.split(/\r\n|\n|\r/);
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return { text, starts, lines, size: bytes.length };
}
export function lineAtByte(starts: number[], size: number, offset: unknown): number | null {
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > size || size === 0) return null;
  let lo = 0, hi = starts.length;
  while (lo + 1 < hi) { const mid = (lo + hi) >>> 1; if (starts[mid] <= offset) lo = mid; else hi = mid; }
  return lo + 1;
}
export const activeJobStatuses = new Set(["processing", "pausing", "paused", "resuming", "changingtool", "simulating"]);
export function createJobTracker() {
  let key = "", retained: number | null = null;
  return { update(input: { key: string; connected: boolean; status: string; move: unknown; read: unknown; size: number }) {
    if (key !== input.key) { key = input.key; retained = null; }
    const valid = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= input.size;
    if (!input.connected) { retained = null; return { mode: "DISCONNECTED", offset: null }; }
    if (!input.key || !activeJobStatuses.has(input.status.toLowerCase())) { retained = null; return { mode: "INACTIVE", offset: null }; }
    if (valid(input.move)) retained = input.move;
    const paused = input.status.toLowerCase() === "paused";
    if (retained !== null) return { mode: paused ? "PAUSED" : valid(input.move) ? "LIVE" : "LAST POSITION", offset: retained };
    return valid(input.read) ? { mode: paused ? "PAUSED / READ POSITION" : "READ POSITION", offset: input.read } : { mode: "UNAVAILABLE", offset: null };
  }};
}
