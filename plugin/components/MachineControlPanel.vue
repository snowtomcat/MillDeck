<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { LAB_MODE } from "../lab/labState";

import { useCncSettings } from "../composables/useCncSettings";
import { useCncMachineState } from "../composables/useCncMachineState";
import type { ConfiguredAction } from "../domain/machineProfile";
import { evaluateActionAvailability } from "../domain/actionPolicy";
import { submitCncCode as sendCncCode, submitConfiguredAction as sendConfiguredAction } from "../infrastructure/dwc/commandAdapter";
import { jobPreparation, preparedJobReady } from "../infrastructure/dwc/jobAdapter";
import { preparedJob } from "../composables/jobWorkspace";

defineProps<{ jobOnly?: boolean }>();

interface ControlAction {
  label: string;
  key: string;
  config: ConfiguredAction;
  tone: string;
  icon?: string;
  confirmMessage?: string;
  rpm?: number;
}

const state = useCncMachineState();
const { profile } = useCncSettings();
const pendingAction = ref<string | null>(null);
const pendingJob = ref<{ id: number | null; name: string; status: string } | null>(null);
const jobBusy = ref(false);
watch(() => [state.connected.value, state.machineStatus.value, preparedJob.value?.id, preparedJob.value?.phase, state.job.value.fileName], () => { pendingAction.value = null; pendingJob.value = null; }, { flush: "sync" });
const selectedSpindleRpm = ref(state.spindle.value.rpm && state.spindle.value.rpm > 0 ? state.spindle.value.rpm : profile.value.spindlePresets.find((item) => item.enabled)?.rpm ?? 6000);
const spindleCommandedRunning = ref(!["STOPPED", "OFF", "UNCONFIGURED", "UNKNOWN", "COMM FAULT"].includes(state.spindle.value.state.toUpperCase()) || (state.spindle.value.rpm ?? 0) > 0);
const spindleIsRunning = computed(() => spindleCommandedRunning.value || !["STOPPED", "OFF", "UNCONFIGURED", "UNKNOWN", "COMM FAULT"].includes(state.spindle.value.state.toUpperCase()) || (state.spindle.value.rpm ?? 0) > 0);

const actions = computed<ControlAction[]>(() => [
  { label: state.machineStatus.value.toLowerCase() === "paused" ? "RESUME" : "START", key: "job.start", icon: "mdi-play", config: profile.value.actions["job.start"], tone: "green", confirmMessage: "Start or resume the current job?" },
  { label: "PAUSE", key: "job.pause", icon: "mdi-pause", config: profile.value.actions["job.pause"], tone: "orange" },
  { label: "CANCEL JOB", key: "job.stop", icon: "mdi-stop", config: profile.value.actions["job.stop"], tone: "red" },
].filter(action => action.config.enabled));
const spindle = computed<ControlAction[]>(() => {
  const result: ControlAction[] = [];
  const start = profile.value.actions["spindle.start"];
  if (start.enabled) result.push({ label: "SPINDLE\nSTART", key: "spindle.start", config: start, tone: "green", confirmMessage: `Start spindle at ${selectedSpindleRpm.value} RPM? Choose another preset first if needed.` });
  for (const preset of profile.value.spindlePresets.filter(item => item.enabled)) {
    result.push({ label: `SPINDLE\n${preset.label}`, key: `spindle.preset.${preset.id}`, config: { enabled: preset.enabled, mode: preset.mode, value: preset.value, confirm: false, policy: preset.policy }, tone: "orange", rpm: preset.rpm });
  }
  const stop = profile.value.actions["spindle.stop"];
  if (stop.enabled) result.push({ label: "SPINDLE\nSTOP", key: "spindle.stop", config: stop, tone: "red" });
  return result;
});

const coolant = computed<ControlAction[]>(() => (["on", "off"] as const).map(mode => {
  const key = `coolant.${mode}` as const;
  const configured = profile.value.actions[key];
  const config: ConfiguredAction = LAB_MODE && !configured.enabled
    ? { ...configured, enabled: true, mode: "gcode", value: `LAB COOLANT=${mode.toUpperCase()}`, confirm: false }
    : configured;
  return { key, label: mode.toUpperCase(), config, tone: "teal", confirmMessage: `Send coolant ${mode.toUpperCase()}?` };
}));

watch(() => state.spindle.value, (value) => {
  const running = !["STOPPED", "OFF", "UNCONFIGURED", "UNKNOWN", "COMM FAULT"].includes(value.state.toUpperCase()) || (value.rpm ?? 0) > 0;
  if (running) spindleCommandedRunning.value = true;
  else if (["STOPPED", "OFF", "COMM FAULT"].includes(value.state.toUpperCase())) spindleCommandedRunning.value = false;
  if (value.rpm !== null && value.rpm > 0) selectedSpindleRpm.value = value.rpm;
});
watch(() => profile.value.spindlePresets, (presets) => {
  if (!presets.some((item) => item.enabled && item.rpm === selectedSpindleRpm.value)) {
    selectedSpindleRpm.value = presets.find((item) => item.enabled)?.rpm ?? 6000;
  }
}, { deep: true });

function actionKey(group: string, action: ControlAction) {
  return `${group}:${action.key}`;
}

function availability(action: ControlAction) {
  if (action.key === "job.stop" && state.machineStatus.value.toLowerCase() !== "paused") return { available: false, reason: "Pause the job and wait for PAUSED before cancelling" };
  if (action.key === "job.start") {
    if (action.config.mode !== "gcode" || action.config.value.trim().toUpperCase() !== "M24") return { available: false, reason: "Custom start binding: review it before using the prepared-job workflow (standard binding is M24)." };
    if (jobBusy.value) return { available: false, reason: "Job start request pending" };
    const paused = state.machineStatus.value.toLowerCase() === "paused" && !!state.job.value.fileName;
    if (!paused && !preparedJobReady()) return { available: false, reason: "No prepared job. Open a file to upload and prepare it without starting." };
  }
  return evaluateActionAvailability(action.config.enabled, action.config.policy, state.availabilitySnapshot.value);
}

function spindleStartCode(action: ConfiguredAction, rpm: number) {
  const value = action.value.trim();
  if (action.mode === "macro") return `M98 P"${value.replace(/"/g, '""')}" S${rpm}`;
  return value.includes("{rpm}") ? value.replaceAll("{rpm}", String(rpm)) : `${value} S${rpm}`;
}

function executeAction(action: ControlAction) {
  if (action.key === "job.start") {
    const ticket = pendingJob.value;
    pendingAction.value = null; pendingJob.value = null;
    if (!ticket || !availability(action).available || ticket.status !== state.machineStatus.value) return;
    let code: string;
    try {
      if (ticket.id === null) {
        if (state.machineStatus.value.toLowerCase() !== "paused" || state.job.value.fileName !== ticket.name) return;
        code = "M24";
      } else code = jobPreparation.startCode(ticket.id);
    } catch { return; }
    jobBusy.value = true;
    void sendCncCode(code, `Start ${ticket.name}`, { ...action.config.policy, allowedStatuses: [ticket.id === null ? "paused" : "idle"], requiresJob: true }).then(sent => { if (sent && ticket.id !== null) jobPreparation.invalidate(); }).finally(() => { jobBusy.value = false; });
    return;
  }
  pendingAction.value = null;
  if (action.rpm !== undefined) {
    selectedSpindleRpm.value = action.rpm;
    if (!spindleIsRunning.value) return;
  }
  const label = action.label.replace("\n", " ");
  if (action.key === "spindle.start") {
    void sendCncCode(spindleStartCode(action.config, selectedSpindleRpm.value), `${label} ${selectedSpindleRpm.value} RPM`, action.config.policy).then((sent) => { if (sent) spindleCommandedRunning.value = true; });
    return;
  }
  if (action.key === "spindle.stop") {
    void sendConfiguredAction(action.config, label).then((sent) => { if (sent) spindleCommandedRunning.value = false; });
    return;
  }
  void sendConfiguredAction(action.config, label);
}

function actionHint(action: ControlAction) {
  const unavailable = availability(action).reason;
  if (unavailable) return unavailable;
  if (action.rpm !== undefined) return spindleIsRunning.value ? `Set spindle to ${action.rpm} RPM` : `Select ${action.rpm} RPM for Spindle Start`;
  return undefined;
}

function requestAction(group: string, action: ControlAction) {
  if (!availability(action).available) return;
  if (action.key === "job.start") {
    const paused = state.machineStatus.value.toLowerCase() === "paused";
    pendingJob.value = { id: paused ? null : preparedJob.value!.id, name: paused ? state.job.value.fileName! : preparedJob.value!.name, status: state.machineStatus.value };
    pendingAction.value = actionKey(group, action);
    return;
  }
  if (action.config.confirm) pendingAction.value = actionKey(group, action);
  else executeAction(action);
}
</script>

<template>
  <section class="machine-controls" :class="{ 'job-only': jobOnly }">
    <div class="control-group job-group">
      <h2>JOB CONTROL</h2>
      <div class="button-row">
        <div v-for="action in actions" :key="action.key" class="action-cell">
          <button :class="action.tone" :disabled="!availability(action).available" :title="availability(action).reason ?? undefined" @click="requestAction('job', action)">
            <v-icon :icon="action.icon" size="44" /><small>{{ action.label }}</small>
          </button>
          <div v-if="pendingAction === actionKey('job', action)" class="confirm-popover" role="dialog" aria-label="Confirm job start">
            <strong>CONFIRM {{ action.label }}</strong><span>{{ pendingJob?.name }}</span><span>{{ action.label === "RESUME" ? "Resume this job?" : "Start this job?" }} Machine motion may begin.</span>
            <div><button type="button" @click="pendingAction = null">CANCEL</button><button class="confirm" type="button" @click="executeAction(action)">{{ action.label }}</button></div>
          </div>
        </div>
      </div>
    </div>
    <div class="divider" />
    <div class="control-group spindle-group">
      <h2>SPINDLE CONTROL <small v-if="!jobOnly">SELECTED {{ selectedSpindleRpm }} RPM</small></h2>
      <div class="button-row">
        <div v-for="action in (jobOnly ? spindle.filter(item => item.rpm === undefined) : spindle)" :key="action.key" class="action-cell">
          <button :class="[action.tone, { selected: action.rpm !== undefined && selectedSpindleRpm === action.rpm }]" :disabled="!availability(action).available" :title="actionHint(action)" @click="requestAction('spindle', action)">{{ action.label }}</button>
          <div v-if="pendingAction === actionKey('spindle', action)" class="confirm-popover" role="dialog" aria-label="Confirm spindle start">
            <strong>CONFIRM SPINDLE</strong><span>{{ action.confirmMessage }}</span>
            <div><button type="button" @click="pendingAction = null">CANCEL</button><button class="confirm" type="button" @click="executeAction(action)">{{ action.label }}</button></div>
          </div>
        </div>
      </div>
    </div>
    <div class="control-group coolant-group">
      <h2>COOLANT</h2>
      <div class="coolant-buttons">
        <div v-for="action in coolant" :key="action.key" class="action-cell">
          <button type="button" class="teal" :disabled="!availability(action).available" :title="availability(action).reason ?? 'Send coolant command; verify feedback'" @click="requestAction('coolant', action)">{{ action.label }}</button>
          <div v-if="pendingAction === actionKey('coolant', action)" class="confirm-popover" role="dialog" aria-label="Confirm coolant command">
            <strong>CONFIRM COOLANT</strong><span>{{ action.confirmMessage }}</span>
            <div><button type="button" @click="pendingAction = null">CANCEL</button><button class="confirm" type="button" @click="executeAction(action)">{{ action.label }}</button></div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.machine-controls { display: grid; grid-template-columns: .7fr 2px 1.5fr minmax(76px,.22fr); gap: 14px; align-items: stretch; padding: 0 4px; background: #222; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; }
.control-group h2 { margin: 4px 0 8px; text-align: center; color: #fff; font: 700 1.15rem ui-monospace, "Cascadia Mono", Consolas, monospace; letter-spacing: .04em; }.control-group h2 small { margin-left: 16px; color: #ff9a36; font: 700 .82rem ui-monospace, "Cascadia Mono", Consolas, monospace; }
.button-row { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 12px; }.action-cell { position: relative; display: flex; min-width: 0; }.action-cell > button { width: 100%; }
button { min-height: 108px; border: 3px solid #777; border-radius: 15px; background: #17191b; color: #fff; font: 800 1.08rem ui-monospace, "Cascadia Mono", Consolas, monospace; white-space: pre-line; touch-action: manipulation; }
button small { display: block; margin-top: 4px; font: 800 1.16rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.green { border-color: #76b94e; }.orange { border-color: #ff7900; }.red { border-color: #ff1020; }
button.selected { border-color:#00bfc9; background:#173b3e; color:#7de5e7; box-shadow:inset 0 0 0 1px #40888d; }.confirm-popover { position: absolute; z-index: 40; bottom: calc(100% + 14px); left: 50%; display: grid; width: 480px; gap: 18px; padding: 22px; transform: translateX(-50%); border: 3px solid #ff7900; border-radius: 14px; background: #111417; color: #fff; box-shadow: 0 10px 30px #000; text-align: center; }.confirm-popover::after { position: absolute; top: 100%; left: 50%; width: 18px; height: 18px; transform: translate(-50%,-9px) rotate(45deg); border-right: 3px solid #ff7900; border-bottom: 3px solid #ff7900; background: #111417; content: ""; }.confirm-popover strong { color: #ff9a36; font-size: 1.3rem; }.confirm-popover span { font-size: 1.08rem; line-height: 1.4; }.confirm-popover > div { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }.confirm-popover button { min-height: 80px; border-width: 3px; border-radius: 10px; font-size: 1.08rem; }.confirm-popover button.confirm { border-color: #76b94e; color: #8cff32; }
.job-group .action-cell:first-child .confirm-popover { left: 0; transform: none; }.job-group .action-cell:first-child .confirm-popover::after { left: 30%; }
button:disabled { opacity: .55; }button:not(:disabled):active { transform: translateY(2px); filter: brightness(1.25); }.divider { background: #737373; }
@media (max-width: 800px) { .machine-controls { grid-template-columns: 1fr; }.divider { display: none; } }
</style>

<style scoped>
.coolant-buttons { display:grid; gap:8px; }.coolant-buttons .action-cell > button { min-height:50px; border-radius:9px; }.teal { border-color:#40888d; }.spindle-group h2 small { color:#a7c6ca; }.coolant-group .confirm-popover { left:auto; right:0; transform:none; }
</style>

<style scoped>.machine-controls.job-only { grid-template-columns:minmax(0,3fr) 2px minmax(0,2fr) minmax(76px,.7fr); gap:10px; border:2px solid #55595c;border-radius:10px;background:#020303;padding:8px; }</style>

<style scoped>
.job-only .button-row { gap:8px; }
.job-only .control-group h2 { font-size:.9rem; }
.job-only .button-row > .action-cell > button { min-height:100px; font-size:.9rem; }
.job-only .button-row button small { font-size:1rem; }
.job-only .spindle-group .confirm-popover { left:auto;right:0;transform:none;width:min(440px,calc(100vw - 40px)); }
@media(max-width:800px){.machine-controls.job-only{grid-template-columns:1fr}.job-only .divider{display:none}}
</style>
