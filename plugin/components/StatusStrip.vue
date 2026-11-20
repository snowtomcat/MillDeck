<script setup lang="ts">
import { manualRecoveryPermitted } from '../domain/driverEmergency';
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { resetFeedbackMapping } from '../domain/driverReset';
import { activeSharedDriverEvents } from '../composables/useSharedDriverEvents';
import ControllerRecovery from './ControllerRecovery.vue';
import { useDriverEmergency } from '../composables/useDriverEmergency';
import DriverRecovery from './DriverRecovery.vue';
import { formatNumeric } from '../domain/numericDisplay';
import { positionSummary } from "../domain/positionTrust";
import { useCncMachineState } from "../composables/useCncMachineState";
import { useCncSettings } from "../composables/useCncSettings";
import { builtInDriverMonitoring, statusDisplayUnits } from "../composables/useStatusDisplay";
const emergency = useDriverEmergency();
const { profile, profileError } = useCncSettings();
const state = useCncMachineState();
const hasManualReset = computed(() => !profileError.value && manualRecoveryPermitted(emergency.model.value) && profile.value.experimentalDriverRecovery && profile.value.driverReset.enabled &&
  profile.value.driverReset.axes.some(binding => binding.enabled && resetFeedbackMapping(binding, profile.value.driverEvents, Boolean(activeSharedDriverEvents()))));
const displayedDriverEvents = computed(() => state.advisoryDriverEvents.value.length ? state.advisoryDriverEvents.value : state.driverEvents.value);
const driverIndicators = computed(() => ["X", "Y", "Z", "A"].map(axis => {
  const retained = emergency.history.value.filter(item => item.axis === axis);
  if (retained.length) return { axis, status:'REPORTED_FAULT', symbol:'!', detail:`${retained.map(item=>item.label).join(', ')}: FAULT REPORTED (history). See recovery for current physical status.` };
  const feedback = state.driverFaults.value;
  const item = feedback.axes.find(value => value.axis === axis);
  if (!feedback.enabled && displayedDriverEvents.value.length) {
    const event = displayedDriverEvents.value.find(value => value.axis === axis);
    const status = event?.state === "FAULT" ? "ALARM" : event?.state ?? "UNMAPPED";
    return { axis, status, symbol: status === "ALARM" ? "!" : status === "REPORTED_OK" ? "·OK" : status === "REHOME" ? "△" : status === "UNMAPPED" ? "—" : "?",
      detail: `${axis}: ${status} — reported event globals only; physical driver health/freshness not verified` };
  }
  let status = "UNKNOWN";
  if (feedback.enabled && item) {
    if (feedback.reason) status = /STALE|expired/i.test(feedback.reason) ? "STALE" : "UNKNOWN";
    else if (item.physical === "FAULT" || item.latched === true) status = "ALARM";
    else if (item.position === "REHOME") status = "REHOME";
    else if (item.physical === "OK" && item.latched === false && item.position === "TRUSTED") status = "OK";
  }
  const symbol = status === "OK" ? "✓" : status === "ALARM" ? "!" : status === "UNKNOWN" ? "?" : "△";
  const detail = !feedback.enabled ? "Monitoring disabled" : feedback.reason ?? (item ? `Physical ${item.physical}; latch ${item.latched ?? "UNKNOWN"}; position ${item.position}` : "Axis not mapped");
  return { axis, status, symbol, detail: `${axis}: ${status} — ${detail}` };
}));
const connectionText = computed(() => state.connected.value ? "ONLINE" : "OFFLINE");
const dangerousStatuses = new Set(["PROCESSING", "PAUSED", "HALTED", "CHANGING TOOL", "CHANGINGTOOL", "SIMULATING", "RESUMING"]);
const machineDanger = computed(() => dangerousStatuses.has(state.machineStatus.value.toUpperCase()));
const spindleRunning = computed(() => {
  const spindleState = state.spindle.value.state.toUpperCase();
  return !["STOPPED", "OFF", "UNCONFIGURED", "UNKNOWN"].includes(spindleState)
    || (state.spindle.value.rpm ?? 0) > 0;
});
const vfdDanger = computed(() => state.vfd.value.enabled && (state.vfd.value.connected === false || (state.vfd.value.fault ?? 0) !== 0));
const details = ref<string | null>(null);
const recoveryOpen = ref(false);
function openRecovery() { details.value = null; recoveryOpen.value = true; }
const helpPanel = ref<HTMLElement | null>(null);
const helpPosition = ref({ top: 0, left: 12, arrow: 24 });
let helpAnchor: HTMLElement | null = null;
async function showHelp(key: string, event: MouseEvent) {
  const anchor = event.currentTarget as HTMLElement;
  if (details.value === key) { details.value = null; return; }
  helpAnchor = anchor;
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(500, window.innerWidth - 24);
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
  helpPosition.value = { top: rect.bottom + 12, left, arrow: Math.max(18, Math.min(width - 24, rect.left + rect.width / 2 - left)) };
  details.value = key;
  await nextTick();
  if (helpPanel.value) {
    helpPosition.value.top = Math.max(12, Math.min(helpPosition.value.top, window.innerHeight - helpPanel.value.offsetHeight - 12));
    helpPanel.value.focus();
  }
}
function dismissHelp(event: Event) {
  if (!helpPanel.value?.contains(event.target as Node) && !helpAnchor?.contains(event.target as Node)) details.value = null;
}
function closeHelp() { details.value = null; }
function helpKey(event: KeyboardEvent) { if (event.key === "Escape") { closeHelp(); helpAnchor?.focus(); } }
onMounted(() => {
  document.addEventListener("pointerdown", dismissHelp, true);
  document.addEventListener("keydown", helpKey);
  window.addEventListener("resize", closeHelp);
  window.addEventListener("scroll", closeHelp, true);
});
onUnmounted(() => {
  document.removeEventListener("pointerdown", dismissHelp, true);
  document.removeEventListener("keydown", helpKey);
  window.removeEventListener("resize", closeHelp);
  window.removeEventListener("scroll", closeHelp, true);
});
const help = computed(() => ({
  state: ["Machine state", "IDLE means the controller has no active job. It does not prove spindle power, a clear work area or safe position."],
  connection: ["DWC connection", "ONLINE means this browser is connected to DWC. A browser reconnect is not, by itself, evidence that the controller or job stopped."],
  alarm: ["Alarms", `Configured controller, profile, driver and VFD alarms. UNKNOWN means some monitoring is unavailable. ${alarmReasons.value.join(". ")}`],
  workplace: ["Work coordinate system", `${state.workplace.value} is the active work offset. It places the workpiece zero relative to machine coordinates; it is separate from homing.`],
  position: ["Position reference", "HOMED means XYZ homing flags are set, with no reported fault/rehome requirement. TRUSTED additionally requires configured fresh physical driver proof. REHOME means referencing is required; UNKNOWN means data is missing."],
  mode: ["Command mode and units", `ABS/INC and mm/inch belong to ${state.statusContext.value.channel}. During a job the file channel is shown; at idle the HTTP command channel is shown. Channels have independent modes. Jog uses scoped commands.`],
  tool: ["Selected tool", "T is the controller tool number. It does not prove which cutter is physically installed."],
  feed: ["Requested feed", "F REQ is controller requested movement speed, not a measured speed. JOG FEED is configured separately; step multipliers change distance."],
  override: ["Feed override", "F OV scales program feed. Acceleration, machine limits and short moves may prevent reaching the requested speed."],
  spindle: ["Spindle status", "Shows configured spindle state or mapped VFD feedback. UNKNOWN does not mean stopped."],
  command: ["Spindle command", "S CMD is the configured active RPM setpoint. A setpoint can remain nonzero while the spindle is stopped."],
  actual: ["Spindle feedback", "S ACT is RPM reported by the configured VFD. A dash means feedback is unavailable; this is not an independent cutter speed measurement."],
  probe: ["Probe input", "RAW is the selected probe input reading. Test the correct input on contact before probing; this display does not validate plate thickness or wiring."],
  coolant: ["Cooling output", "Shows configured cooling feedback when available. Output state does not prove water flow."],
  drivers: ["Driver monitoring", `${state.driverFaults.value.enabled ? (state.driverFaults.value.reason ?? "Configured monitoring active.") : state.advisoryDriverEvents.value.length ? "Driver feedback is informational only and does not interlock motion. Manual reset requires a validated recovery configuration." : state.driverEvents.value.length ? "Event globals are monitored. Reported OK is not live physical-health or heartbeat proof; this mode does not enable the strict motion interlock." : "Monitoring is disabled. No driver health conclusion is available."} ${driverIndicators.value.map(item => item.detail).join(". ")}`],
} as Record<string, string[]>)[details.value ?? "state"]);
const positionState = computed(() => positionSummary(state.connected.value, state.visibleAxes.value, state.driverFaults.value, state.driverEvents.value));
const alarmReasons = computed(() => {
  const result: string[] = [];
  if (profileError.value) result.push(`Profile: ${profileError.value}`);
  for (const event of state.driverEvents.value.filter(item => item.state === 'FAULT' && !driverIndicators.value.some(indicator => indicator.axis === item.axis && indicator.status === 'ALARM'))) result.push(`${event.axis}: reported driver fault`);
  if (state.machineStatus.value.toUpperCase() === "HALTED") result.push("Controller halted");
  if (state.vfd.value.enabled && state.vfd.value.connected === false) result.push("VFD communication fault");
  if (state.vfd.value.enabled && state.vfd.value.fault !== null && state.vfd.value.fault !== 0) result.push(`VFD fault ${state.vfd.value.fault}`);
  for (const item of driverIndicators.value) if (item.status === "ALARM") result.push(item.detail);
  return result;
});
const alarmLabel = computed(() => alarmReasons.value.length ? String(alarmReasons.value.length) : !state.connected.value || !state.driverFaults.value.enabled || !!state.driverFaults.value.reason ? "UNKNOWN" : "0");
const requestedFeed = computed(() => {
  const value = state.feed.value.programMmMin;
  return value === null ? "—" : (statusDisplayUnits.value === "in" ? value / 25.4 : value).toFixed(statusDisplayUnits.value === "in" ? 2 : 0);
});
const toolLabel = computed(() => state.statusContext.value.tool === null ? "UNKNOWN" : state.statusContext.value.tool < 0 ? "NONE" : `T${state.statusContext.value.tool}`);
</script>

<template>
  <div class="status-area">
    <ControllerRecovery />
    <DriverRecovery v-if="recoveryOpen" @close="recoveryOpen = false" />
    <div class="status-strip" :class="{ 'has-danger': machineDanger || alarmReasons.length > 0 }" role="status" aria-label="CNC machine status">
      <button type="button" class="machine-state cell-state" :class="{ danger: machineDanger }" @click="showHelp('state', $event)">{{ state.machineStatus.value }}</button>
      <button type="button" class="cell-connection" @click="showHelp('connection', $event)">{{ connectionText }}</button>
      <button type="button" class="cell-alarm" :class="{ danger: alarmReasons.length > 0 }" @click="state.driverEvents.value.some(item => item.state === 'FAULT' || item.state === 'REHOME') ? openRecovery() : showHelp('alarm', $event)">ALARM <b>{{ alarmLabel }}</b></button>
      <button type="button" class="cell-workplace" @click="showHelp('workplace', $event)">{{ state.workplace.value }}</button>
      <button type="button" class="cell-position" @click="showHelp('position', $event)">POS <b>{{ positionState }}</b></button>
      <button type="button" class="cell-mode" @click="showHelp('mode', $event)">MODE <b>{{ state.statusContext.value.mode === 'UNKNOWN' ? '—' : state.statusContext.value.mode }},</b> <b>{{ state.statusContext.value.units === 'UNKNOWN' ? '—' : state.statusContext.value.units }}</b></button>
      <button type="button" class="cell-tool" @click="showHelp('tool', $event)">TOOL <b>{{ toolLabel }}</b></button>
      <button type="button" class="feed-cell" @click="showHelp('feed', $event)">F REQ <b :title="requestedFeed"><span :style="requestedFeed.length > 4 ? { fontSize: `${4 / requestedFeed.length}em` } : undefined">{{ requestedFeed }}</span></b><small>{{ statusDisplayUnits }}/min</small></button>
      <button type="button" class="cell-override" @click="showHelp('override', $event)">F OV <b>{{ state.feed.value.overridePercent === null ? '—' : `${formatNumeric(state.feed.value.overridePercent)}%` }}</b></button>
      <button type="button" class="cell-spindle" :class="{ danger: spindleRunning || vfdDanger }" @click="showHelp('spindle', $event)">SPDL <b>{{ state.spindle.value.state }}</b></button>
      <button type="button" class="cell-rpm" @click="showHelp('command', $event)">S CMD <b>{{ state.statusContext.value.spindleCommand === null ? '—' : formatNumeric(state.statusContext.value.spindleCommand) }}</b></button>
      <button type="button" class="cell-rpm" @click="showHelp('actual', $event)">S ACT <b>{{ state.statusContext.value.spindleActual === null ? '—' : formatNumeric(state.statusContext.value.spindleActual) }}</b></button>
      <button type="button" class="cell-probe" @click="showHelp('probe', $event)">PROBE <b>{{ state.probe.value }}</b></button>
      <button type="button" class="cell-coolant" @click="showHelp('coolant', $event)">COOLANT <b>{{ state.coolant.value }}</b></button>
      <button v-if="builtInDriverMonitoring || state.driverFaults.value.enabled || driverIndicators.some(item=>item.status==='ALARM'||item.status==='REPORTED_FAULT') || state.driverEvents.value.some(item=>item.state==='FAULT'||item.state==='REHOME')" type="button" class="driver-status" aria-label="Driver feedback details" @click="state.advisoryDriverEvents.value.length && !state.driverFaults.value.enabled && !hasManualReset ? showHelp('drivers', $event) : openRecovery()"><small>{{ state.driverFaults.value.enabled ? 'DRIVERS' : state.advisoryDriverEvents.value.length ? 'DRIVER MONITOR' : state.driverEvents.value.length ? 'DRIVER EVENTS' : 'DRIVERS OFF' }}</small><div class="driver-axes"><span v-for="item in driverIndicators" :key="item.axis" :class="item.status.toLowerCase()" :title="item.detail" :aria-label="item.detail">{{ item.axis }}{{ item.symbol }}</span></div></button>
    </div>
    <div v-if="details" ref="helpPanel" class="touch-help" role="dialog" tabindex="-1" aria-labelledby="status-help-title" :style="{ top: `${helpPosition.top}px`, left: `${helpPosition.left}px` }">
      <span class="help-arrow" aria-hidden="true" :style="{ left: `${helpPosition.arrow}px` }" />
      <h2 id="status-help-title">{{ help?.[0] }}</h2><p>{{ help?.[1] }}</p>
    </div>
  </div>
</template>

<style scoped>
.status-strip { display: flex; min-height: 56px; align-items: stretch; overflow-x: auto; border: 2px solid #55595c; border-radius: 9px; background: #020303; font: 750 .96rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.status-strip > span,.status-strip > button { display: inline-flex; align-items: center; padding: 0 12px; border-right: 3px solid #383838; white-space: nowrap; }.status-strip b { margin-left: 7px; color: #d5e1e5; font-size: 1.12rem; }.machine-state { background:#10241b; border-left:4px solid #76b94e; font-weight:900; color: #a0d67c; font-size: 1.25rem; }.status-strip.has-danger { border-color: #ff2638; box-shadow: inset 0 0 0 1px rgba(255,38,56,.3); }.status-strip span.danger { background: rgba(255,20,38,.2); color: #ff3547; }.status-strip span.danger b { color: #ff3547; }.lab-state { margin-left: auto; color: #ffbf57; }
.driver-status { display:flex; flex-direction:column; justify-content:center; align-items:center; gap:3px; padding:4px 10px; border-right:3px solid #383838; }.driver-status small { font-size:.7rem; }.driver-axes { display:flex; gap:8px; }.driver-axes span { white-space:nowrap; color:#89959c; }.driver-axes .ok { color:#16ed63; }.driver-axes .alarm { color:#ff3547; }.driver-axes .stale,.driver-axes .rehome { color:#ffc34d; }
.status-strip > button { background:transparent; color:inherit; font:inherit; border:0; border-right:3px solid #383838; cursor:pointer; }.status-strip > * { flex-shrink:0; }.status-strip small { margin-left:5px; font-size:.65rem; }.status-strip > .driver-status { margin-left:auto; padding:4px 10px; border-right:0; flex-direction:column; }.status-details { position:absolute; z-index:60; right:12px; max-width:640px; max-height:60vh; overflow:auto; padding:16px; background:#10171c; border:2px solid #ff7900; border-radius:8px; font-size:.85rem; }.status-details button { float:right; padding:8px; background:#17232c; color:#fff; border:1px solid #586b78; }.status-details p { margin:10px 0; }.status-details .danger { color:#ff5260; }.status-strip button.danger { color:#ff3547; background:#401019; }
</style>

<style scoped>
.status-strip button.danger { border:2px solid #ff3547; font-weight:900; }.status-strip button.danger b { color:#ff6673; }.status-strip .machine-state.danger { border-left-color:#ff3547; font-weight:900; }
</style>

<style scoped>
.touch-help { width:min(740px,calc(100vw - 32px)); max-height:85vh; overflow:auto; padding:28px; border:3px solid #00bfc9; border-radius:14px; background:#10171c; color:#fff; }
.touch-help::backdrop { background:#000b; }.touch-help h2 { font-size:1.6rem; color:#00d3dd; }.touch-help p { font-size:1.35rem; line-height:1.6; margin:20px 0; }.touch-help button { width:100%; min-height:72px; background:#17232c; color:#fff; border:2px solid #00bfc9; font-size:1.3rem; }
.status-strip > .machine-state { background:#10241b; color:#a0d67c; }
</style>

<style scoped>
.touch-help { position:fixed; z-index:80; box-sizing:border-box; width:min(500px,calc(100vw - 24px)); max-height:70vh; margin:0; overflow:visible; padding:20px; border:2px solid #00bfc9; border-radius:10px; background:#10171c; color:#fff; box-shadow:0 8px 24px #000b; }
.touch-help p { font-size:1.2rem; line-height:1.45; margin:12px 0 0; max-height:50vh; overflow:auto; }.touch-help h2 { font-size:1.3rem; margin:0; }.help-arrow { position:absolute; top:-8px; width:14px; height:14px; background:#10171c; border-left:2px solid #00bfc9; border-top:2px solid #00bfc9; transform:rotate(45deg); }
</style>

<style scoped>
.driver-axes .reported_ok { color:#00cbd5; }.driver-axes .unmapped { color:#89959c; }
</style>

<style scoped>
/* Fixed outer slots: controller values and alarm borders must never move neighbours.
   Keep overflow bounded for unexpected/custom values rather than growing the row. */
.status-strip{font-size:.9rem;font-variant-numeric:tabular-nums;}
.status-strip > button{box-sizing:border-box;flex:0 0 auto;width:calc(var(--status-ch, 12) * 1ch + 18px);min-width:0;padding:0 6px;overflow:hidden;}
.status-strip > button b{font-size:inherit;min-width:0;overflow:hidden;text-overflow:ellipsis;margin-left:5px;}
.status-strip > .cell-state{--status-ch:13;}
.status-strip > .cell-connection{--status-ch:7;}
.status-strip > .cell-alarm{--status-ch:13;}
.status-strip > .cell-workplace{--status-ch:5;}
.status-strip > .cell-position{--status-ch:11;}
.status-strip > .cell-mode{--status-ch:14;}
.status-strip > .cell-tool{--status-ch:12;}
.status-strip > .feed-cell{--status-ch:14;display:flex;gap:4px;padding:0 6px;width:calc(14ch + 24px);flex:0 0 calc(14ch + 24px);}
.status-strip > .feed-cell b{flex:0 0 4ch;width:4ch;min-width:4ch;margin:0;text-align:right;}
.status-strip > .feed-cell small{margin:0;}
.status-strip > .cell-override{--status-ch:11;}
.status-strip > .cell-spindle{--status-ch:15;}
.status-strip > .cell-rpm{--status-ch:11;}
.status-strip > .cell-probe{--status-ch:14;}
.status-strip > .cell-coolant{--status-ch:15;}
.status-strip > .driver-status{--status-ch:18;flex:1 0 calc(18ch + 24px);padding:4px 6px;}
.driver-axes{gap:4px;}.driver-axes span{display:inline-block;width:4ch;text-align:center;}
.status-strip > button.danger{border:0;border-right:3px solid #383838;box-shadow:inset 0 0 0 2px #ff3547;}
</style>

<style scoped>
.reported_fault { color: #ffbf69; }
</style>
