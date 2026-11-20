import { computed, ref, onMounted, onUnmounted } from "vue";
import { useMachineStore } from "@/stores/machine";

import type { AxisSnapshot } from "../domain/cncState";
import { formatWorkplace, homingSummary } from "../domain/cncState";
import type { MachineAvailabilitySnapshot } from "../domain/actionPolicy";
import { useCncSettings } from "./useCncSettings";
import { LAB_MODE, selectedScenario, labConnected } from "../lab/labState";

import { globalValue, numeric, boolean, vfdState, jobProgress } from "../domain/modelFeedback";
import { resetInProgress } from './recoveryActivity';
import { cleanNumeric } from '../domain/numericDisplay';
import { statusChannel } from '../domain/statusChannel';
import { useUiStore } from "@/stores/ui";
import { readDriverFaults } from "../domain/driverFault";
import { hasRunnableJob } from "../domain/jobPreparation";
import { preparedJobReady } from "../infrastructure/dwc/jobAdapter";
import { activeSharedDriverEvents } from "./useSharedDriverEvents";
import { builtInDriverMonitoring } from "./useStatusDisplay";
import { readBuiltInDriverEvents, readDriverEvents } from "../domain/driverEvents";

export function useCncMachineState() {
  const machine = useMachineStore();
  const { profile, profileError } = useCncSettings();
  const ui = useUiStore();
  const feedbackClock = ref(performance.now());
  let freshnessTimer: ReturnType<typeof setInterval> | undefined;
  onMounted(() => { freshnessTimer = setInterval(() => { feedbackClock.value = performance.now(); }, 250); });
  onUnmounted(() => { if (freshnessTimer !== undefined) clearInterval(freshnessTimer); });

  const axes = computed<Array<AxisSnapshot>>(() => {
    if (LAB_MODE) return selectedScenario.value.axes;
    if (!connected.value) return [];
    return (machine.model.move?.axes ?? []).filter((axis) => axis != null).map((axis) => ({
      letter: String(axis.letter),
      homed: axis.homed === true,
      visible: axis.visible === true,
      workPosition: numeric(axis.userPosition),
      machinePosition: numeric(axis.machinePosition),
    }));
  });

  const visibleAxes = computed(() => axes.value.filter((axis) => axis.visible && profile.value.axes[axis.letter.toUpperCase() as keyof typeof profile.value.axes] !== false));
  const workplace = computed(() => formatWorkplace(LAB_MODE ? selectedScenario.value.workplaceNumber : (connected.value ? (machine.model.move.motionSystems[machine.selectedMotionSystem]?.workplaceNumber ?? machine.model.move.workplaceNumber) : null)));
  const homing = computed(() => homingSummary(visibleAxes.value));
  const machineStatus = computed(() => LAB_MODE ? selectedScenario.value.machineStatus : (connected.value ? String(machine.model.state.status ?? "unknown").toUpperCase() : "DISCONNECTED"));
  const connected = computed(() => LAB_MODE ? labConnected.value : machine.isConnected && !machine.isConnecting && !machine.isReconnecting && !machine.isDisconnecting);

  const commandedSpindle = computed(() => {
    if (LAB_MODE) return selectedScenario.value.spindle;
    if (!connected.value) return { state: "UNKNOWN", rpm: null };
    const configured = machine.model.spindles.find((item) => item !== null && item.state != null && String(item.state) !== "unconfigured");
    if (!configured) return { state: "UNKNOWN", rpm: null as number | null };
    return {
      state: String(configured.state).toUpperCase(),
      rpm: numeric(configured.current),
    };
  });

  const vfd = computed(() => {
    if (LAB_MODE && selectedScenario.value.vfd) return selectedScenario.value.vfd;
    if (!profile.value.vfdFeedback.enabled) return { enabled: false, connected: null, running: null, actualRpm: null, targetRpm: null, fault: null };
    if (LAB_MODE) {
      const scenario = selectedScenario.value.vfd;
      return scenario ?? { enabled: true, connected: true, running: (selectedScenario.value.spindle.rpm ?? 0) > 0, actualRpm: selectedScenario.value.spindle.rpm, targetRpm: selectedScenario.value.spindle.rpm, fault: 0 };
    }
    if (!connected.value) return { enabled: true, connected: null, running: null, actualRpm: null, targetRpm: null, fault: null };
    const settings = profile.value.vfdFeedback;
    return {
      enabled: true,
      connected: boolean(globalValue(machine.model, settings.connectedGlobal)),
      running: boolean(globalValue(machine.model, settings.runningGlobal)),
      actualRpm: numeric(globalValue(machine.model, settings.actualRpmGlobal)),
      targetRpm: numeric(globalValue(machine.model, settings.targetRpmGlobal)),
      fault: numeric(globalValue(machine.model, settings.faultGlobal)),
    };
  });

  const spindle = computed(() => {
    if (!vfd.value.enabled) return commandedSpindle.value;
    const state = vfdState(vfd.value);
    return { state, rpm: vfd.value.connected === true ? vfd.value.actualRpm : null };
  });

  const statusContext = computed(() => {
    // Explicit synthetic values in Lab; live modes belong to the executing file channel.
    if (LAB_MODE) return { tool: 0 as number | null, mode: "ABS", units: "mm", channel: "Synthetic Lab file channel", spindleCommand: selectedScenario.value.spindle.rpm, spindleActual: selectedScenario.value.vfd?.actualRpm ?? null };
    if (!connected.value) return { tool: null, mode: "UNKNOWN", units: "UNKNOWN", channel: "Disconnected", spindleCommand: null, spindleActual: null };
    const context = statusChannel(machine.model.inputs ?? [], machine.selectedMotionSystem, machine.isSbcMode || machine.isStandaloneMode ? 'HTTP' : null, String(machine.model.state.status));
    const tool = numeric(machine.model.move.motionSystems[machine.selectedMotionSystem]?.currentTool ?? machine.model.state.currentTool);
    const spindle = machine.model.spindles.find(item => item != null && String(item.state) !== "unconfigured");
    return { tool, ...context, spindleCommand: numeric(spindle?.active), spindleActual: vfd.value.enabled && vfd.value.connected === true ? vfd.value.actualRpm : null };
  });

  const probe = computed(() => {
    if (LAB_MODE) return selectedScenario.value.probe.state;
    if (!connected.value) return "UNKNOWN";
    const index = profile.value.probes.primary === "wireless" ? profile.value.probes.wirelessIndex : profile.value.probes.wiredIndex;
    const configured = machine.model.sensors.probes[index];
    const raw = configured?.value?.[0];
    return typeof raw === "number" ? `RAW ${raw}` : "UNKNOWN";
  });

  const coolant = computed(() => LAB_MODE ? selectedScenario.value.coolant : "UNKNOWN");
  const driverEventModel = computed(() => LAB_MODE ? selectedScenario.value.driverFaultFixture?.model ?? {} : machine.model);
  const driverEvents = computed(() => readDriverEvents(profile.value.driverEvents, driverEventModel.value, connected.value));
  const advisoryDriverEvents = computed(() => {
    if (!builtInDriverMonitoring.value || profileError.value) return [];
    // Reuse effective mappings for presentation; admission still reads driverEvents independently.
    if (activeSharedDriverEvents() || profile.value.driverEvents.axes.length) return driverEvents.value;
    return readBuiltInDriverEvents(driverEventModel.value, connected.value);
  });
  const feed = computed(() => {
    if (LAB_MODE) return selectedScenario.value.feed;
    const speed = connected.value ? numeric(machine.model.move.motionSystems[machine.selectedMotionSystem]?.currentMove.requestedSpeed ?? machine.model.move.currentMove.requestedSpeed) : null;
    const factor = connected.value ? numeric(machine.model.move.motionSystems[machine.selectedMotionSystem]?.speedFactor ?? machine.model.move.speedFactor) : null;
    return { programMmMin: speed === null ? null : cleanNumeric(speed * 60), overridePercent: factor === null ? null : cleanNumeric(factor * 100) };
  });
  const job = computed(() => {
    if (LAB_MODE) return selectedScenario.value.job;
    if (!connected.value) return { fileName: null, progress: null };
    return { fileName: machine.model.job.file?.fileName ?? null, progress: jobProgress(machine.printingFilePosition, machine.model.job.file?.size) };
  });
  const messages = computed(() => LAB_MODE ? selectedScenario.value.messages : [
    ...(connected.value && machine.model.state.displayMessage ? [machine.model.state.displayMessage] : []),
    ...ui.logMessages.slice(-6).map((item) => [item.title, item.message].filter(Boolean).join(": ")),
  ]);
  const availabilitySnapshot = computed<MachineAvailabilitySnapshot>(() => ({
    connected: connected.value,
    status: machineStatus.value,
    homedAxes: visibleAxes.value.filter((axis) => axis.homed).map((axis) => axis.letter.toUpperCase()),
    jobLoaded: hasRunnableJob(machineStatus.value, job.value.fileName, preparedJobReady()),
    driverFaults: driverFaults.value,
    driverEvents: driverEvents.value,
    resetting: resetInProgress.value,
  }));

  const driverFaults = computed(() => {
    void feedbackClock.value; // Re-evaluate expiry even when the OM does not change.
    const fixture = LAB_MODE ? selectedScenario.value.driverFaultFixture : undefined;
    return readDriverFaults(fixture?.settings ?? profile.value.driverFaults, fixture?.model ?? (LAB_MODE ? {} : machine.model), connected.value);
  });

  return {
    axes,
    availabilitySnapshot,
    connected,
    statusContext,
    coolant,
    driverFaults,
    driverEvents,
    advisoryDriverEvents,
    feed,
    homing,
    job,
    labMode: LAB_MODE,
    machineStatus,
    messages,
    probe,
    spindle,
    vfd,
    visibleAxes,
    workplace,
  };
}
