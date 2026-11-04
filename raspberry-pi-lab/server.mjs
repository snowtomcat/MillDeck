import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import process from "node:process";

import { appendCommandRecord, enforceRetention } from "./logStore.mjs";

const host = process.env.DWCCNC_LOG_HOST || "127.0.0.1";
const port = Number.parseInt(process.env.DWCCNC_LOG_PORT || "8091", 10);
const logDirectory = process.env.DWCCNC_LOG_DIR || "/opt/dsf/sd/logs/dwccnc";
const retentionDays = Number.parseInt(process.env.DWCCNC_LOG_RETENTION_DAYS || "30", 10);
const apiKey = process.env.DWCCNC_LOG_KEY || "";
const allowedOrigins = new Set((process.env.DWCCNC_ALLOWED_ORIGINS || "http://127.0.0.1:3001,http://localhost:3001").split(",").map((item) => item.trim()).filter(Boolean));
const maxBodyBytes = 64 * 1024;

if (!["127.0.0.1", "::1", "localhost"].includes(host) && !apiKey) {
  throw new Error("DWCCNC_LOG_KEY is required when listening beyond loopback");
}

function sendJson(response, status, body, origin) {
  if (origin && allowedOrigins.has(origin)) response.setHeader("Access-Control-Allow-Origin", origin);
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Origin" });
  response.end(`${JSON.stringify(body)}\n`);
}

function keyMatches(candidate) {
  if (!apiKey) return true;
  const expected = Buffer.from(apiKey);
  const actual = Buffer.from(candidate || "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) throw Object.assign(new Error("Request body is too large"), { statusCode: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Request body must be valid JSON"), { statusCode: 400 }); }
}

const server = createServer(async (request, response) => {
  const origin = request.headers.origin;
  if (request.method === "OPTIONS") {
    if (!origin || !allowedOrigins.has(origin)) return sendJson(response, 403, { error: "Origin is not allowed" });
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-DWCCNC-Log-Key");
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Vary", "Origin");
    response.writeHead(204);
    return response.end();
  }

  if (request.method === "GET" && request.url === "/healthz") {
    return sendJson(response, 200, { status: "ok", service: "dwccnc-command-log", controllerConnection: false }, origin);
  }

  if (request.method !== "POST" || request.url !== "/api/v1/commands") {
    return sendJson(response, 404, { error: "Not found" }, origin);
  }
  if (origin && !allowedOrigins.has(origin)) return sendJson(response, 403, { error: "Origin is not allowed" });
  if (!keyMatches(request.headers["x-dwccnc-log-key"])) return sendJson(response, 401, { error: "Invalid log service key" }, origin);

  try {
    const record = await readJson(request);
    await appendCommandRecord(logDirectory, record);
    await enforceRetention(logDirectory, retentionDays);
    return sendJson(response, 202, { accepted: true }, origin);
  } catch (error) {
    const status = Number.isInteger(error?.statusCode) ? error.statusCode : /Invalid|missing|Expected|timestamp/.test(error?.message) ? 400 : 500;
    return sendJson(response, status, { error: status === 500 ? "Unable to persist command record" : error.message }, origin);
  }
});

server.listen(port, host, () => {
  process.stdout.write(`DWCCNC command log listening on http://${host}:${port}\nLog directory: ${logDirectory}\nController connection: disabled\n`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
