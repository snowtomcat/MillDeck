export const DIAGNOSTIC_LIMIT = 1000;

export interface DiagnosticEntry {
  id: number;
  timestamp: string;
  timeSource: "event" | "receipt";
  kind: string;
  message: string;
  visibility: string;
  online: boolean;
  monotonicMs: number;
}

export function redactDiagnostic(value: string): string {
  const redacted = value.replace(/(authorization\s*[=:]\s*)(?:Bearer|Basic)\s+[^\s&,;]+/gi, "$1[REDACTED]")
    .replace(/((?:password|api[_-]?key|token|authorization|sessionKey)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;]+)/gi, "$1[REDACTED]");
  return redacted.length > 1200 ? `${redacted.slice(0, 1188)} [TRUNCATED]` : redacted;
}

export function appendDiagnostic(entries: DiagnosticEntry[], entry: DiagnosticEntry, limit = DIAGNOSTIC_LIMIT): DiagnosticEntry[] {
  return [...entries, { ...entry, message: redactDiagnostic(entry.message) }].slice(-limit);
}
