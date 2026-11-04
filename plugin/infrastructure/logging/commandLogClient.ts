import type { CommandLoggingSettings } from "../../domain/machineProfile";

export interface CommandAuditRecord {
  timestamp: string;
  command: string;
  label: string;
  result: "SIMULATED" | "SUCCEEDED" | "FAILED";
  reply: string | null;
  machineState: string;
  workplace: string;
  source: "dwc" | "lab";
  sessionId: string;
}

export async function persistCommandAudit(
  settings: CommandLoggingSettings,
  record: CommandAuditRecord,
): Promise<void> {
  if (!settings.enabled) return;
  const endpoint = settings.endpoint.trim();
  if (!endpoint) throw new Error("Command logging is enabled but no endpoint is configured");

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), Math.max(250, settings.timeoutMs));
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (settings.apiKey.trim()) headers["X-DWCCNC-Log-Key"] = settings.apiKey.trim();
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(record),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Command log service returned HTTP ${response.status}`);
  } finally {
    window.clearTimeout(timeout);
  }
}
