import { DIAGNOSTIC_LIMIT } from "../domain/diagnosticLog";
import { onMounted, onUnmounted, watch } from "vue";
import { useUiStore } from "@/stores/ui";
import { useMachineStore } from "@/stores/machine";
import { diagnosticEntries, recordDiagnostic } from "./browserDiagnosticBuffer";

const seen = new WeakSet<object>();

export function useConnectionDiagnostics() {
  const ui = useUiStore();
  const machine = useMachineStore();
  watch(() => ui.logMessages.slice(), messages => {
    for (const item of messages) {
      if (seen.has(item)) continue;
      seen.add(item);
      recordDiagnostic("console", [item.title, item.message].filter(Boolean).join(": "), item.time);
    }
  }, { immediate: true });
  watch(() => [machine.isConnected, machine.isReconnecting, machine.isConnecting, machine.isDisconnecting], value => {
    recordDiagnostic("connection", `connected=${value[0]} reconnecting=${value[1]} connecting=${value[2]} disconnecting=${value[3]}`);
  }, { immediate: true });
  watch(() => machine.model.state.displayMessage, message => {
    if (message) recordDiagnostic("controller-message", message);
  }, { immediate: true });

  const visibility = () => recordDiagnostic("browser", `visibility=${document.visibilityState}`);
  const online = () => recordDiagnostic("browser", `online=${navigator.onLine}`);
  const error = (event: ErrorEvent) => recordDiagnostic("browser-error", event.message || "Script error (details unavailable)");
  const rejection = (event: PromiseRejectionEvent) => recordDiagnostic("browser-error", event.reason instanceof Error ? event.reason.message : "Unhandled promise rejection (details omitted)");
  let timer: ReturnType<typeof setInterval> | undefined;
  onMounted(() => {
    recordDiagnostic("diagnostics", `CNC page mounted; memory-only rolling log, maximum ${DIAGNOSTIC_LIMIT} events`);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", online); window.addEventListener("offline", online);
    window.addEventListener("error", error); window.addEventListener("unhandledrejection", rejection);
    let last = performance.now();
    timer = setInterval(() => {
      const now = performance.now(); const lag = now - last - 1000; last = now;
      if (lag >= 1000) recordDiagnostic("event-loop-delay", `Timer delayed by ${Math.round(lag)} ms; may include background throttling or sleep`);
    }, 1000);
  });
  onUnmounted(() => {
    if (timer) clearInterval(timer);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("online", online); window.removeEventListener("offline", online);
    window.removeEventListener("error", error); window.removeEventListener("unhandledrejection", rejection);
    recordDiagnostic("diagnostics", "CNC page unmounted; active browser/viewer monitoring paused");
  });
  return diagnosticEntries;
}
