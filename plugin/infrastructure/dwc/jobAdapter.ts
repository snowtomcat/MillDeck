import { useMachineStore } from "@/stores/machine";
import { LAB_MODE, labConnected, selectedScenario } from "../../lab/labState";
import { createJobPreparation } from "../../domain/jobPreparation";
import { preparedJob } from "../../composables/jobWorkspace";
import { recordDiagnostic } from "../../composables/browserDiagnosticBuffer";
import { watch } from "vue";

export function jobContext() {
  const machine = useMachineStore();
  return { machine: LAB_MODE ? "mock" : machine.connector?.hostname ?? "",
    connected: LAB_MODE ? labConnected.value : machine.isConnected && !machine.isConnecting && !machine.isReconnecting && !machine.isDisconnecting,
    idle: (LAB_MODE ? selectedScenario.value.machineStatus : String(machine.model.state.status)).toLowerCase() === "idle" };
}
export const jobPreparation = createJobPreparation({
  context: jobContext,
  unique: () => Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, "0")).join(""),
  upload: async (path, text) => {
    if (!LAB_MODE) await useMachineStore().upload({ filename: path, content: typeof text === "string" ? new Blob([text], { type: "text/plain" }) : text }, true, false, true, true);
  },
  changed: job => {
    preparedJob.value = job;
    if (job) recordDiagnostic("job", `${job.phase.toUpperCase()}: ${job.name}${job.error ? ": " + job.error : ""}`);
  },
});
// This browser workspace outlives routes. Invalidate any prepared selection on
// connection transitions even while another DWC page is displayed.
if (!LAB_MODE) {
  const machine = useMachineStore();
  watch(() => [machine.connector, machine.isConnected, machine.isConnecting, machine.isReconnecting, machine.isDisconnecting], () => jobPreparation.invalidate(), { flush: "sync" });
}
export function preparedJobReady() {
  const context = jobContext();
  return context.connected && context.idle && preparedJob.value?.phase === "ready" && preparedJob.value.machine === context.machine;
}
