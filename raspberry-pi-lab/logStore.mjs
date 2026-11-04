import { promises as fs } from "node:fs";
import path from "node:path";

const REQUIRED_TEXT_FIELDS = ["timestamp", "command", "label", "result", "machineState", "workplace", "source", "sessionId"];

export function normalizeCommandRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object");
  const record = {};
  for (const field of REQUIRED_TEXT_FIELDS) {
    if (typeof value[field] !== "string" || !value[field].trim()) throw new Error(`Invalid or missing ${field}`);
    record[field] = value[field].trim();
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(record.timestamp) || !Number.isFinite(Date.parse(record.timestamp))) throw new Error("timestamp must be an ISO date-time");
  if (!["SIMULATED", "SUCCEEDED", "FAILED"].includes(record.result)) throw new Error("result must be SIMULATED, SUCCEEDED, or FAILED");
  if (!["lab", "dwc"].includes(record.source)) throw new Error("source must be lab or dwc");
  record.reply = typeof value.reply === "string" ? value.reply.slice(0, 8192) : null;
  record.receivedAt = new Date().toISOString();
  return record;
}

export async function appendCommandRecord(logDirectory, record) {
  const normalized = normalizeCommandRecord(record);
  await fs.mkdir(logDirectory, { recursive: true });
  const day = normalized.timestamp.slice(0, 10);
  const file = path.join(logDirectory, `commands-${day}.jsonl`);
  await fs.appendFile(file, `${JSON.stringify(normalized)}\n`, { encoding: "utf8", mode: 0o640 });
  return file;
}

export async function enforceRetention(logDirectory, retentionDays, now = Date.now()) {
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error("retentionDays must be a positive integer");
  let entries;
  try { entries = await fs.readdir(logDirectory, { withFileTypes: true }); }
  catch (error) { if (error?.code === "ENOENT") return []; throw error; }
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const entry of entries) {
    const match = /^commands-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(entry.name);
    if (!entry.isFile() || !match) continue;
    const fileDay = Date.parse(`${match[1]}T00:00:00.000Z`);
    if (!Number.isFinite(fileDay) || fileDay >= cutoff) continue;
    const target = path.resolve(logDirectory, entry.name);
    if (path.dirname(target) !== path.resolve(logDirectory)) throw new Error(`Unsafe retention target: ${target}`);
    await fs.unlink(target);
    removed.push(target);
  }
  return removed;
}
