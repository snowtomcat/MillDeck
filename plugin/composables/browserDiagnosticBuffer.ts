// Shared browser-only buffer. No controller/store/transport dependency.
import { shallowRef } from "vue";
import { appendDiagnostic, type DiagnosticEntry } from "../domain/diagnosticLog";
export const diagnosticEntries = shallowRef<DiagnosticEntry[]>([]);
let sequence = 0;
export function recordDiagnostic(kind: string, message: string, eventTime?: Date) {
  const valid = eventTime instanceof Date && Number.isFinite(eventTime.getTime());
  diagnosticEntries.value = appendDiagnostic(diagnosticEntries.value, {
    id: ++sequence, timestamp: (valid ? eventTime : new Date()).toISOString(),
    timeSource: valid ? "event" : "receipt", kind, message,
    visibility: typeof document === "undefined" ? "unavailable" : document.visibilityState, online: typeof navigator === "undefined" ? false : navigator.onLine,
    monotonicMs: Math.round(performance.now()),
  });
}
