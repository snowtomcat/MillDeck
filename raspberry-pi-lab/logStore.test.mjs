import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { appendCommandRecord, enforceRetention, normalizeCommandRecord } from "./logStore.mjs";

const sample = {
  timestamp: "2026-08-19T02:03:04.000Z",
  command: "M98 P\"0:/macros/CNC/Home XY.g\"",
  label: "Home XY",
  result: "SIMULATED",
  reply: "SIMULATED",
  machineState: "IDLE",
  workplace: "G54",
  source: "lab",
  sessionId: "test-session",
};

test("normalizes an audit record and rejects missing fields", () => {
  assert.equal(normalizeCommandRecord(sample).command, sample.command);
  assert.throws(() => normalizeCommandRecord({ ...sample, command: "" }), /command/);
  assert.throws(() => normalizeCommandRecord({ ...sample, result: "UNKNOWN" }), /result/);
  assert.throws(() => normalizeCommandRecord({ ...sample, source: "controller" }), /source/);
});

test("appends JSON Lines using daily rotation", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "dwccnc-log-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = await appendCommandRecord(directory, sample);
  assert.equal(path.basename(file), "commands-2026-08-19.jsonl");
  const rows = (await fs.readFile(file, "utf8")).trim().split("\n");
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0]).sessionId, "test-session");
});

test("retention deletes only expired command log files", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "dwccnc-retention-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(path.join(directory, "commands-2026-01-01.jsonl"), "{}\n");
  await fs.writeFile(path.join(directory, "notes.txt"), "keep\n");
  const removed = await enforceRetention(directory, 30, Date.parse("2026-08-19T12:00:00Z"));
  assert.equal(removed.length, 1);
  assert.equal(await fs.readFile(path.join(directory, "notes.txt"), "utf8"), "keep\n");
});
