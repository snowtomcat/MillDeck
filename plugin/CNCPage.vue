<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";

import { useConnectionDiagnostics } from "./composables/useConnectionDiagnostics";
import MachineUtilitiesPage from "./components/MachineUtilitiesPage.vue";
import JobMonitor from "./components/JobMonitor.vue";
import GCodePreview from "./components/GCodePreview.vue";
import DroPanel from "./components/DroPanel.vue";
import JogPanel from "./components/JogPanel.vue";
import MachineControlPanel from "./components/MachineControlPanel.vue";
import OverridePanel from "./components/OverridePanel.vue";
import StatusStrip from "./components/StatusStrip.vue";
import { useCncSettings } from "./composables/useCncSettings";
import { useCncMachineState } from "./composables/useCncMachineState";
import { buttonSoundEnabled, playButtonFeedback, toggleButtonSound } from "./composables/useButtonFeedback";
import CommandLog from "./lab/CommandLog.vue";
import ConnectionLog from "./components/ConnectionLog.vue";
import LabControls from "./lab/LabControls.vue";
import { submitCncCode as sendCncCode, submitConfiguredAction as sendConfiguredAction } from "./infrastructure/dwc/commandAdapter";
import { evaluateActionAvailability } from "./domain/actionPolicy";
import type { CncActionId } from "./domain/machineProfile";
import { createConfirmationGate } from "./domain/confirmationGate";
import { guardedMotionAvailability, guardedMotionPolicy, type GuardedMotionId } from "./domain/guardedMotion";
import { recordDiagnostic } from "./composables/browserDiagnosticBuffer";
import { useMachineStore } from "@/stores/machine";
import { lightOutputState } from "./domain/lighting";

useConnectionDiagnostics();
const state = useCncMachineState();
const { profile } = useCncSettings();
const machine = useMachineStore();
const lightRequested = ref<"on" | "off" | "unknown">("unknown");
const lightBusy = ref(false);
let lightGeneration = 0;
const lightState = computed(() => profile.value.lighting.feedbackPort !== null && !state.labMode
  ? lightOutputState(machine.model, profile.value.lighting.feedbackPort, state.connected.value) : state.connected.value ? lightRequested.value : "unknown");
const lightTarget = computed(() => lightState.value === "on" ? "off" : "on");
const lightAvailability = computed(() => {
  if (!profile.value.lighting.enabled) return { available: false, reason: "Configure work-light ON/OFF in CNC Settings" };
  const action = profile.value.lighting[lightTarget.value];
  return evaluateActionAvailability(action.enabled, action.policy, state.availabilitySnapshot.value);
});
watch(() => [state.connected.value, JSON.stringify(profile.value.lighting)], () => { lightGeneration++; lightRequested.value = "unknown"; }, { flush: "sync" });
async function toggleLight() {
  if (lightBusy.value || !lightAvailability.value.available) return;
  const target = lightTarget.value, token = lightGeneration;
  lightBusy.value = true;
  try { const sent = await sendConfiguredAction(profile.value.lighting[target], `Work light ${target.toUpperCase()}`); if (sent && token === lightGeneration) lightRequested.value = target; }
  finally { lightBusy.value = false; }
}
const workspace = ref("cnc");
const labPanelOpen = ref(false);
type PageGuardedMotionId = Extract<GuardedMotionId, CncActionId>;
const pendingMotion = ref<PageGuardedMotionId | null>(null);
const motionDialog = ref<HTMLDialogElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);
const prerequisitesChecked = ref(false);
const motionBusy = ref(false);
const confirmation = createConfirmationGate<PageGuardedMotionId>();
const context = computed(() => JSON.stringify({ profile: profile.value,
  connected: state.connected.value, status: state.machineStatus.value,
  homed: state.availabilitySnapshot.value.homedAxes, workplace: state.workplace.value,
  spindle: state.spindle.value, faults: state.driverFaults.value }));

function cancelMotion() {
  confirmation.cancel(); pendingMotion.value = null; prerequisitesChecked.value = false;
  motionDialog.value?.close();
}

async function requestMotion(id: PageGuardedMotionId) {
  if (motionBusy.value || !availability(id).available) return;
  confirmation.request(id, context.value); pendingMotion.value = id; prerequisitesChecked.value = false;
  await nextTick();
  if (pendingMotion.value === id) { motionDialog.value?.showModal(); cancelButton.value?.focus(); }
}

async function confirmMotion() {
  if (!prerequisitesChecked.value || motionBusy.value) return;
  const id = confirmation.take(context.value);
  if (!id || id !== pendingMotion.value || !availability(id).available) { cancelMotion(); return; }
  motionBusy.value = true;
  cancelMotion();
  const action = profile.value.actions[id];
  try { await sendConfiguredAction({ ...action, policy: guardedMotionPolicy(id, action.policy) }, id === "return.w0" ? "Return work XY zero" : `Z probe ${id.split(".")[1]}`); }
  finally { motionBusy.value = false; }
}
watch(context, () => {
  if (pendingMotion.value) recordDiagnostic("command", "Motion confirmation cancelled: controller state or profile changed");
  cancelMotion();
}, { flush: "sync" });

function availability(id: CncActionId) {
  const action = profile.value.actions[id];
  if (motionBusy.value && ["probe.wired", "probe.wireless", "return.w0"].includes(id)) return { available: false, reason: "Motion request pending" };
  if (id === "probe.wired" || id === "probe.wireless" || id === "return.w0") {
    return guardedMotionAvailability(id, action, state.availabilitySnapshot.value, state.spindle.value);
  }
  return evaluateActionAvailability(action.enabled, action.policy, state.availabilitySnapshot.value);
}

function haltMachine() {
  void sendCncCode("M112", "Machine halt");
}

onMounted(() => document.body.classList.add("dwccnc-route"));
onUnmounted(() => { cancelMotion(); document.body.classList.remove("dwccnc-route"); });
</script>

<template>
  <div class="cnc-page" @pointerdown.capture="playButtonFeedback">
    <div class="workspace-tabs" aria-label="CNC workspace">
      <button class="workspace-tab" :class="{ active: workspace === 'cnc' }" @click="workspace = 'cnc'" type="button">CNC CONTROL</button>
      <button class="workspace-tab" :class="{ active: workspace === 'job' }" @click="workspace = 'job'" type="button">JOB CONTROL</button>
      <button class="workspace-tab" :class="{ active: workspace === 'machine' }" type="button" @click="workspace = 'machine'">MACHINE</button>
      <span class="workspace-spacer" />
      <span class="touch-target">TOUCH · 1920×1080</span>
      <div v-if="state.labMode" class="lab-tools"><button type="button" class="lab-toggle" :aria-expanded="labPanelOpen" @click="labPanelOpen = !labPanelOpen">LAB · SIMULATED</button><div v-show="labPanelOpen" class="lab-popover"><button type="button" class="lab-close" @click="labPanelOpen = false">CLOSE</button><LabControls /></div></div>
      <button class="sound-toggle" type="button" :aria-pressed="buttonSoundEnabled" :aria-label="buttonSoundEnabled ? 'Button sound on' : 'Button sound off'" :title="buttonSoundEnabled ? 'Button sound on' : 'Button sound off'" @click="toggleButtonSound">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9h4l5-4v14l-5-4H3z" /><path v-if="buttonSoundEnabled" d="M16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14" /><path v-else d="m16 9 5 6m0-6-5 6" /></svg>
      </button>
      <button class="sound-toggle light-toggle" type="button" :disabled="lightBusy || !lightAvailability.available" :aria-pressed="lightState === 'unknown' ? 'mixed' : lightState === 'on'" :aria-label="`Work light ${lightState}; turn ${lightTarget}`" :title="lightAvailability.reason ?? `Work light output ${lightState}; turn ${lightTarget}`" @click="toggleLight">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18h6M10 21h4M8 13a6 6 0 1 1 8 0c-1 1-1 2-1 3H9c0-1 0-2-1-3Z" /><path v-if="lightState === 'off'" d="m3 3 18 18" /></svg>
      </button>
      <button class="machine-halt" type="button" title="Software halt only — not a substitute for a hardwired emergency stop" :disabled="!state.connected.value" @click="haltMachine">
        <strong>MACHINE HALT</strong><small>SOFTWARE · M112</small>
      </button>

    </div>


    <StatusStrip />


    <MachineUtilitiesPage v-if="workspace === 'machine'" />
    <main v-show="workspace !== 'machine'" class="console-grid" :class="{ 'job-layout': workspace === 'job' }">
        <GCodePreview class="preview-panel" />

        <CommandLog v-if="state.labMode && workspace === 'cnc'" class="command-panel" />
        <ConnectionLog v-else class="message-panel" />

        <JobMonitor v-if="workspace === 'job'" class="job-monitor" />
        <MachineControlPanel :job-only="workspace === 'job'" class="machine-control-panel" />
        <DroPanel v-if="workspace === 'cnc'" />
        <OverridePanel v-if="workspace === 'cnc'" />
          <div v-if="workspace === 'cnc'" class="motion-column">
            <div class="utility-grid">
              <fieldset class="return-group panel-frame">
                <legend>RETURN</legend>
                <button type="button" :disabled="!availability('return.w0').available" :title="availability('return.w0').reason ?? undefined" @click="requestMotion('return.w0')">W0<sub>0</sub></button>
              </fieldset>
              <fieldset class="probing-group panel-frame">
                <legend>PROBING</legend>
                <div v-if="profile.actions['probe.wired'].enabled" class="probe-action">
                  <button class="wired-probe" type="button" :disabled="!availability('probe.wired').available" :title="availability('probe.wired').reason ?? undefined" @click="requestMotion('probe.wired')">Z-PROBE<br>WIRED</button>
                </div>
                <div v-if="profile.actions['probe.wireless'].enabled" class="probe-action">
                  <button type="button" :disabled="!availability('probe.wireless').available" :title="availability('probe.wireless').reason ?? undefined" @click="requestMotion('probe.wireless')">Z-PROBE<br>WIRELESS</button>
                </div>
              </fieldset>
            </div>
            <JogPanel />
          </div>
    </main>
    <dialog ref="motionDialog" class="motion-confirm" aria-labelledby="motion-confirm-title" @cancel.prevent="cancelMotion" @close="cancelMotion">
      <form @submit.prevent="confirmMotion">
        <h2 id="motion-confirm-title">{{ pendingMotion === 'return.w0' ? 'RETURN TO WORK XY ZERO' : pendingMotion === 'probe.wired' ? 'Z-PROBE · WIRED' : 'Z-PROBE · WIRELESS' }}</h2>
        <p v-if="pendingMotion === 'return.w0'">The reviewed macro must raise Z to a safe clearance, move X/Y to zero of {{ state.workplace.value }}, and leave Z raised. It must not fall back to machine home.</p>
        <p v-else>Z will move. Check the probe setup.</p>
        <p v-if="pendingMotion === 'return.w0'">Verify the reviewed macro and clear path before proceeding.</p>
        <label><input v-model="prerequisitesChecked" type="checkbox"> Verify the setup</label>
        <div><button ref="cancelButton" type="button" autofocus @click="cancelMotion">CANCEL</button><button type="submit" :disabled="!prerequisitesChecked || motionBusy">{{ pendingMotion === 'return.w0' ? 'RETURN XY' : 'RUN PROBE' }}</button></div>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.motion-confirm { width:min(640px,calc(100vw - 32px)); max-height:90vh; overflow:auto; padding:28px; border:3px solid #ff7900; border-radius:14px; background:#111417; color:#fff; font-size:1.5rem; line-height:1.5; }
.motion-confirm::backdrop { background:#000b; }.motion-confirm h2 { color:#ffad55; font-size:1.65rem; }.motion-confirm label { display:flex; align-items:center; gap:16px; padding:22px 0; }.motion-confirm input { width:34px; height:34px; flex-shrink:0; }.motion-confirm form > div { display:flex; gap:20px; margin-top:18px; }.motion-confirm button { flex:1; min-height:76px; border:3px solid #00bfc9; background:#151719; color:#fff; font:inherit; }.motion-confirm button:disabled { opacity:.4; }.return-group small { display:block; padding:6px; color:#ffad55; font-size:.8rem; }
.cnc-page { min-height: 100vh; padding: 6px 8px 10px; background: #050607; color: #f5f7f8; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; }
.workspace-tabs { display: flex; flex-wrap: wrap; min-height: 44px; align-items: center; gap: 8px; padding: 3px 0; background: #161718; }
.workspace-tab { min-width: 160px; min-height: 36px; border: 2px solid #606265; border-radius: 7px; background: #454545; color: #fff; font: 500 .95rem ui-monospace, "Cascadia Mono", Consolas, monospace; }
.workspace-tab.active { border-color: #36595d; border-bottom: 3px solid #00bfc9; background: #17191b; color: #42cbd0; font-weight: 800; }
.workspace-spacer { flex: 1; }.touch-target { color: #7f8990; font: 700 .7rem ui-monospace, Consolas, monospace; }.machine-halt { display: flex; min-width: 174px; min-height: 38px; flex-direction: column; align-items: center; justify-content: center; padding: 2px 14px; border: 3px solid #ff1020; border-radius: 8px; background: repeating-linear-gradient(135deg,#9f0010,#9f0010 9px,#d80016 9px,#d80016 15px); color: #fff; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; line-height: 1; }.machine-halt strong { font-size: .88rem; }.machine-halt small { margin-top: 3px; font-size: .58rem; }.machine-halt:disabled { opacity: .5; }.sound-toggle { display:flex; align-items:center; justify-content:center; min-width:44px; min-height: 44px; margin-right: 24px; padding: 0 10px; border: 2px solid #55595c; border-radius: 7px; background: #17191b; color: #aeb8be; font: 800 .72rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.sound-toggle[aria-pressed="true"] { border-color: #13c913; color: #38e544; }
.console-grid { display: grid; grid-template-columns: minmax(620px, 1.35fr) minmax(250px, .55fr) minmax(400px, .8fr); grid-template-rows: 394px 150px 180px 170px; gap: 8px; min-height: 918px; margin-top: 8px; }
.preview-panel { grid-column: 1; grid-row: 1 / 3; }.command-panel, .message-panel { grid-column: 1; grid-row: 3; }.machine-control-panel { grid-column: 1 / 3; grid-row: 4; }.dro-panel { grid-column: 2 / 4; grid-row: 1; }.override-panel { grid-column: 2; grid-row: 2 / 4; }.motion-column { grid-column: 3; grid-row: 2 / 5; display: grid; grid-template-rows: 132px minmax(0, 1fr); gap: 8px; min-height: 0; }
.panel-frame { border: 2px solid #55595c; border-radius: 10px; background: #020303; }
.live-feedback { padding: 10px; color: #bce4c1; overflow-wrap: anywhere; }.live-feedback.failed { background: #4c111b; color: #fff; }
.preview-panel { position: relative; overflow: hidden; }
.message-panel { display: flex; flex-direction: column; justify-content: center; padding: 12px; color: #ff7b00; font: 700 1rem ui-monospace, Consolas, monospace; }
.utility-grid { display: grid; grid-template-columns: .72fr 1.45fr; gap: 8px; min-height: 0; }.utility-grid fieldset { min-width: 0; margin: 0; padding: 8px; }.utility-grid legend { margin: 0 auto; padding: 0 10px; color: #fff; font: 700 .82rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.utility-grid button { min-height: 92px; border: 3px solid #ff7900; border-radius: 12px; background: #151719; color: #fff; font: 800 .9rem ui-monospace, "Cascadia Mono", Consolas, monospace; touch-action: manipulation; }.return-group button { width: 100%; font-size: 1.45rem; }.probing-group { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }.probing-group legend { grid-column: 1 / 3; }.probe-action { position: relative; min-width: 0; }.probe-action > button { width: 100%; }.probing-group .wired-probe { background: repeating-linear-gradient(135deg, #151719 0, #151719 10px, #6f3900 10px, #6f3900 13px); box-shadow: inset 0 0 0 1px #ff9a36; }.probe-confirm { position: absolute; z-index: 45; right: 0; bottom: calc(100% + 14px); display: grid; width: 480px; gap: 18px; padding: 22px; border: 3px solid #ff7900; border-radius: 14px; background: #111417; box-shadow: 0 10px 30px #000; text-align: center; }.probe-confirm strong { color: #ff9a36; font-size: 1.3rem; }.probe-confirm span { font-size: 1.08rem; line-height: 1.4; }.probe-confirm > div { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }.probe-confirm button { min-height: 80px; border-width: 3px; border-radius: 10px; font-size: 1.08rem; }.probe-confirm button.confirm { border-color: #70f000; color: #8cff32; }.utility-grid button:disabled { opacity: .55; }
@media (max-width: 1600px) { .workspace-tab { min-width: 120px; }.console-grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: 420px 180px auto auto auto auto; min-height: 0; }.preview-panel,.command-panel,.message-panel,.machine-control-panel,.dro-panel,.override-panel,.motion-column { grid-column: 1; grid-row: auto; }.motion-column { grid-template-rows: 132px auto; } }
@media (max-width: 800px) { .workspace-tabs { overflow-x: auto; }.touch-target { display: none; } }
</style>

<style>
body.dwccnc-route .v-main > div:has(> .global-container) { display: none !important; }
body.dwccnc-route .route-area { padding: 0 !important; }
</style>

<style scoped>
.lab-tools { position:relative; }.lab-toggle,.lab-close { min-height:36px; padding:5px 10px; border:1px solid #8d704a; border-radius:6px; background:#17191b; color:#ffbf57; font:700 .7rem ui-monospace,Consolas,monospace; }.lab-popover { position:absolute; z-index:70; right:0; top:calc(100% + 8px); width:min(760px,calc(100vw - 32px)); max-height:70vh; overflow:auto; padding:8px; background:#10171c; border:1px solid #8d704a; border-radius:8px; }.lab-close { display:block; margin-left:auto; margin-bottom:6px; }
</style>

<style scoped>
/* Wide touch workspace shares the viewport with DWC's app bar. */
@media (min-width:1601px) and (min-height:900px) {
  .cnc-page { height:calc(100dvh - var(--v-layout-top,64px)); min-height:0; box-sizing:border-box; display:flex; flex-direction:column; }
  .workspace-tabs,.status-area { flex-shrink:0; }
  .console-grid { flex:1; min-height:0; grid-template-rows:minmax(260px,1fr) 150px 180px 154px; }
}
</style>

<style scoped>
.sound-toggle { margin-right:0; }.light-toggle { margin-right:24px; border-color:#d5ad20; color:#f5d442; }.light-toggle[aria-pressed="true"] { border-color:#ffe25b; color:#ffe878; background:#443906; }.light-toggle:disabled { opacity:.45; }
</style>

<style scoped>
.console-grid.job-layout { grid-template-columns:minmax(0,1fr) minmax(0,1fr); grid-template-rows:minmax(360px,1fr) 170px 150px; min-height:720px; }.job-layout .preview-panel { grid-column:1; grid-row:1 / 3; }.job-layout .command-panel,.job-layout .message-panel { grid-column:1; grid-row:3; }.job-layout .job-monitor { grid-column:2; grid-row:1 / 3; }.job-layout .machine-control-panel { grid-column:2; grid-row:3; }
@media(max-width:1000px){.console-grid.job-layout{display:flex;flex-direction:column}.job-layout .preview-panel{min-height:420px}.job-layout .job-monitor{height:580px}.job-layout .command-panel{min-height:170px}}
</style>

<style scoped>
/* Share the available height between DRO, overrides and jog. */
@media (min-width:1601px) and (min-height:900px) {
 .cnc-page .console-grid:not(.job-layout){grid-template-rows:minmax(240px,1fr) 160px 190px 154px;}
 .cnc-page .console-grid:not(.job-layout) .override-panel{display:grid;grid-template-rows:repeat(3,minmax(0,1fr));gap:12px;}
 .cnc-page .console-grid:not(.job-layout) .override-panel :deep(.override-row){margin-bottom:0;display:flex;flex-direction:column;justify-content:center;}
 .cnc-page .console-grid:not(.job-layout) .override-panel :deep(.controls){min-height:64px;}
}
/* Keep the viewer alongside DRO and bring jog above the log at laptop widths. */
@media (min-width: 1000px) and (max-width: 1600px) {
  .cnc-page .console-grid:not(.job-layout) {
    grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr);
    grid-template-rows: 280px 330px auto 180px;
  }
  .cnc-page .console-grid:not(.job-layout) > .preview-panel { grid-area: 1 / 1; }
  .cnc-page .console-grid:not(.job-layout) > .dro-panel { grid-area: 1 / 2; min-width: 0; }
  .cnc-page .console-grid:not(.job-layout) > .override-panel { grid-area: 2 / 1; min-width: 0; }
  .cnc-page .console-grid:not(.job-layout) > .motion-column { grid-area: 2 / 2; grid-template-rows: 108px minmax(0, 1fr); }
  .cnc-page .console-grid:not(.job-layout) > .machine-control-panel { grid-area: 3 / 1 / 4 / 3; }
  .cnc-page .console-grid:not(.job-layout) > :is(.command-panel, .message-panel) { grid-area: 4 / 1 / 5 / 3; }
  .cnc-page .dro-panel :deep(:is(.dro-head, .dro-body)) {
    grid-template-columns: 100px 100px minmax(0, 1fr) minmax(0, 1fr);
  }
  .cnc-page .dro-panel :deep(.dro-head) { font-size: .95rem; }
  .cnc-page .dro-panel :deep(.button-cluster) { grid-template-columns: 42px minmax(0, 1fr); padding-right: 4px; }
  .cnc-page .dro-panel :deep(.position-column) { font-size: clamp(1.1rem, 1.8vw, 1.65rem); }
  .cnc-page .dro-panel :deep(.position-column .position-cell) { padding-right: 6px; }
  .cnc-page .dro-panel :deep(.machine-column b small) { min-width: 0; font-size: .75rem; }
  .cnc-page .preview-panel:not(.expanded) :deep(.viewer-viewport) { bottom: 145px; }
  .cnc-page .preview-panel:not(.expanded) :deep(.viewer-overlay) { padding: 4px 14px; gap: 6px; }
  .cnc-page .motion-column :deep(.utility-grid button) { min-height: 72px; }
  .cnc-page .motion-column :deep(.jog-panel) { grid-template-rows: minmax(0, 1fr) 46px 46px; }
}
</style>
