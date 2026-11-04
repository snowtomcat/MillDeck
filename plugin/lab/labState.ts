import { computed, ref } from "vue";

import { LAB_SCENARIOS } from "./scenarios";
import type { LabCommand } from "./types";
import { createMockProducer, type ProducerAction } from "./mockProducer";
import { createMockRecovery } from "./mockRecovery";

const query = new URLSearchParams(window.location.search);
const localHost = ["127.0.0.1", "localhost"].includes(window.location.hostname);
const hostedLab = import.meta.env.VITE_DWCCNC_HOSTED_LAB === "1";

let rememberedLocalLab = false;
try { rememberedLocalLab = sessionStorage.getItem("dwccnc.localLab") === "1"; } catch { /* Query-only fallback. */ }
export const LAB_MODE = hostedLab || (import.meta.env.DEV && localHost && (query.get("dwccncLab") === "1" || rememberedLocalLab));

const selectedScenarioId = ref(LAB_SCENARIOS[0].id);
const commandLog = ref<LabCommand[]>([]);
let nextCommandId = 1;
const scenarioState = ref(structuredClone(LAB_SCENARIOS[0]));
let producer: ReturnType<typeof createMockProducer> | null = null;
const producerLabel = ref("NO DRIVER PRODUCER");
let recovery: ReturnType<typeof createMockRecovery> | null = null;
const recoveryPhase = ref("IDLE");
const recoveryReason = ref("Synthetic recovery only; no firmware bindings");

export const selectedScenario = computed(() => scenarioState.value);
export const labConnected = computed(() => selectedScenario.value.connected && selectedScenario.value.driverFaultFixture?.transportConnected !== false);

// Fictional producer only: never polls a controller or clears a fault/rehome flag.
if (LAB_MODE) setInterval(() => {
  producer?.tick();
  recovery?.poll();
  recoveryPhase.value = recovery?.workflow.phase ?? "IDLE";
  recoveryReason.value = recovery?.workflow.reason ?? "Synthetic recovery only; no firmware bindings";
  producerLabel.value = producer?.label ?? "NO DRIVER PRODUCER";
}, 500);

export function useCncLab() {
  function selectScenario(id: string) {
    const source = LAB_SCENARIOS.find(item => item.id === id);
    if (!source) return;
    selectedScenarioId.value = id;
    scenarioState.value = structuredClone(source);
    producer = scenarioState.value.driverFaultFixture ? createMockProducer(scenarioState.value.driverFaultFixture) : null;
    recovery = producer ? createMockRecovery(scenarioState.value) : null;
    recoveryPhase.value = recovery?.workflow.phase ?? "IDLE";
    producerLabel.value = producer?.label ?? "NO DRIVER PRODUCER";
  }
  function controlProducer(action: ProducerAction) {
    producer?.control(action);
    if (["fail", "disconnect", "restart"].includes(action)) recovery?.invalidate();
    producerLabel.value = producer?.label ?? "NO DRIVER PRODUCER";
  }
  function controlRecovery(action: Parameters<NonNullable<typeof recovery>["control"]>[0]) {
    recoveryReason.value = recovery?.control(action) ?? "No synthetic driver fixture";
    recoveryPhase.value = recovery?.workflow.phase ?? "IDLE";
  }

  function recordCommand(code: string, label: string) {
    if (code === "LAB COOLANT=ON") scenarioState.value.coolant = "FLOOD";
    if (code === "LAB COOLANT=OFF") scenarioState.value.coolant = "OFF";
    commandLog.value.unshift({
      id: nextCommandId++,
      timestamp: new Date().toLocaleTimeString(),
      label,
      code,
      result: "SIMULATED",
    });
  }

  function clearCommands() {
    commandLog.value = [];
  }

  return { commandLog, clearCommands, labMode: LAB_MODE, scenarios: LAB_SCENARIOS, selectedScenario, selectedScenarioId, selectScenario, recordCommand, producerLabel, controlProducer, recoveryPhase, recoveryReason, controlRecovery };
}
