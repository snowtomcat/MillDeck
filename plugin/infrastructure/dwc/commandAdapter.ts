import { useMachineStore } from "@/stores/machine";
import { useCacheStore } from "@/stores/cache";
import { ref } from "vue";
import { readDriverFaults } from "../../domain/driverFault";
import { readDriverEvents } from '../../domain/driverEvents';
import { resetInProgress, controllerRecoveryInProgress } from '../../composables/recoveryActivity';
import { effectiveDriverEvents } from '../../composables/useSharedDriverEvents';

import type { ConfiguredAction } from "../../domain/machineProfile";
import { DEFAULT_CNC_PROFILE, normalizeProfile, resolveActionCode } from "../../domain/machineProfile";
import { evaluateActionAvailability, type ActionAvailabilityPolicy, type MachineAvailabilitySnapshot } from "../../domain/actionPolicy";
import { formatWorkplace } from "../../domain/cncState";
import { assertSuccessfulReply } from "../../domain/modelFeedback";
import { persistCommandAudit } from "../logging/commandLogClient";
import { LAB_MODE, selectedScenario, labConnected, useCncLab } from "../../lab/labState";
import { recordDiagnostic } from "../../composables/browserDiagnosticBuffer";
import { hasRunnableJob } from "../../domain/jobPreparation";
import { preparedJobReady } from "./jobAdapter";

export const COMMANDS_ENABLED = true;
export const commandFeedback = ref<{ failed: boolean; message: string } | null>(null);
const SESSION_ID = globalThis.crypto?.randomUUID?.() ?? `dwccnc-${Date.now().toString(36)}`;

function runtimeSnapshot(): MachineAvailabilitySnapshot {
  const profile = normalizeProfile(useCacheStore().plugins.DWCCNC?.machineProfile);
  const axes = profile.axes;
  const axisEnabled = (letter: string) => axes[letter.toUpperCase() as keyof typeof axes] !== false;
  if (LAB_MODE) {
    return {
      connected: labConnected.value,
      resetting: resetInProgress.value,
      driverEvents: readDriverEvents(profile.driverEvents, selectedScenario.value.driverFaultFixture?.model ?? {}, labConnected.value),
      status: selectedScenario.value.machineStatus,
      homedAxes: selectedScenario.value.axes.filter((axis) => axis.visible && axis.homed && axisEnabled(axis.letter)).map((axis) => axis.letter.toUpperCase()),
      jobLoaded: hasRunnableJob(selectedScenario.value.machineStatus, selectedScenario.value.job.fileName, preparedJobReady()),
      driverFaults: readDriverFaults(selectedScenario.value.driverFaultFixture?.settings ?? profile.driverFaults,
        selectedScenario.value.driverFaultFixture?.model ?? {}, labConnected.value),
    };
  }
  const machine = useMachineStore();
  const modelJob = machine.model.job as unknown as { file?: { fileName?: string | null } };
  return {
    connected: machine.isConnected && !machine.isConnecting && !machine.isReconnecting && !machine.isDisconnecting,
    resetting: resetInProgress.value,
    driverEvents: readDriverEvents(effectiveDriverEvents(profile.driverEvents), machine.model, machine.isConnected && !machine.isReconnecting),
    status: String(machine.model.state.status ?? "unknown"),
    homedAxes: machine.model.move.axes.filter((axis) => axis != null && axis.visible === true && axis.homed === true && axisEnabled(String(axis.letter))).map((axis) => String(axis.letter).toUpperCase()),
    jobLoaded: hasRunnableJob(String(machine.model.state.status), modelJob?.file?.fileName, preparedJobReady()),
    driverFaults: readDriverFaults(profile.driverFaults, machine.model,
      machine.isConnected && !machine.isConnecting && !machine.isReconnecting && !machine.isDisconnecting),
  };
}

function loggingSettings() {
  try {
    const cache = useCacheStore();
    return normalizeProfile(cache.plugins.DWCCNC?.machineProfile).logging;
  } catch {
    return DEFAULT_CNC_PROFILE.logging;
  }
}

function audit(code: string, label: string, result: "SIMULATED" | "SUCCEEDED" | "FAILED", reply: string | null) {
  const machine = useMachineStore();
  const machineState = LAB_MODE ? selectedScenario.value.machineStatus : String(machine.model.state.status ?? "unknown");
  const workplaceNumber = LAB_MODE ? selectedScenario.value.workplaceNumber : machine.model.move.workplaceNumber;
  void persistCommandAudit(loggingSettings(), {
    timestamp: new Date().toISOString(),
    command: code,
    label,
    result,
    reply,
    machineState,
    workplace: formatWorkplace(workplaceNumber),
    source: LAB_MODE ? "lab" : "dwc",
    sessionId: SESSION_ID,
  }).catch((error) => console.warn("Unable to persist the DWCCNC command log", error));
}

export async function sendCncCode(code: string, label = "CNC command", policy?: ActionAvailabilityPolicy): Promise<string> {
  recordDiagnostic("command", `${label}: REQUEST ${code}`);
  try {
  if (controllerRecoveryInProgress.value && code.trim() !== 'M112') throw new Error('Controller recovery/policy operation pending; normal commands are blocked');
  if (resetInProgress.value && policy?.recoveryMode !== 'stop' && code.trim() !== 'M112') throw new Error('Driver reset pending; normal commands are blocked');
  if (policy) {
    const availability = evaluateActionAvailability(true, policy, runtimeSnapshot());
    if (!availability.available) throw new Error(`${label}: ${availability.reason}`);
  }
  if (LAB_MODE) {
    useCncLab().recordCommand(code, label);
    audit(code, label, "SIMULATED", "SIMULATED");
    recordDiagnostic("command", `${label}: SIMULATED (no controller command)`);
    return "SIMULATED";
  }

  const machine = useMachineStore();
  if (!machine.isConnected) {
    throw new Error("Cannot send CNC command while DWC is disconnected");
  }
    const reply = assertSuccessfulReply(await machine.sendCode(code, false, true));
    audit(code, label, "SUCCEEDED", String(reply ?? ""));
    recordDiagnostic("command", `${label}: ACCEPTED${reply ? "" : " (empty reply; not physical completion proof)"}`);
    // sendCode(..., false, true) logs nonempty replies in DWC. The UI log
    // bridge records that once as [console]; do not echo the same reply here.
    return reply;
  } catch (error) {
    audit(code, label, "FAILED", error instanceof Error ? error.message : String(error));
    recordDiagnostic("command", `${label}: REJECTED / FAILED: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
}

export async function sendConfiguredAction(action: ConfiguredAction, label: string): Promise<string> {
  const availability = evaluateActionAvailability(action.enabled, action.policy, runtimeSnapshot());
  if (!availability.available) {
    recordDiagnostic("command", `${label}: REJECTED: ${availability.reason}`);
    return Promise.reject(new Error(`${label}: ${availability.reason}`));
  }
  return sendCncCode(resolveActionCode(action), label, action.policy);
}

// UI event handlers consume rejections after showing a touch-visible result.
// Programmatic callers keep the rejecting send* API for tests and orchestration.
async function submit(operation: () => Promise<string>, label: string): Promise<boolean> {
  try {
    const reply = await operation();
    commandFeedback.value = { failed: false, message: `${label}: ${reply || "DWC accepted command; verify machine feedback"}` };
    return true;
  } catch (error) {
    commandFeedback.value = { failed: true, message: `${label}: ${error instanceof Error ? error.message : String(error)}` };
    return false;
  }
}

export function submitCncCode(code: string, label = "CNC command", policy?: ActionAvailabilityPolicy) {
  return submit(() => sendCncCode(code, label, policy), label);
}

export function submitConfiguredAction(action: ConfiguredAction, label: string) {
  return submit(() => sendConfiguredAction(action, label), label);
}
