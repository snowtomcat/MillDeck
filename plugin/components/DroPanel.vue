<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { statusDisplayUnits } from "../composables/useStatusDisplay";

import { useCncSettings } from "../composables/useCncSettings";
import { useCncMachineState } from "../composables/useCncMachineState";
import { formatPosition } from "../domain/cncState";
import type { CncActionId } from "../domain/machineProfile";
import { evaluateActionAvailability } from "../domain/actionPolicy";
import { submitConfiguredAction as sendConfiguredAction } from "../infrastructure/dwc/commandAdapter";
import { createWorkZeroMarkers, zeroActionForWorkplace } from "../domain/workZero";
import { recordDiagnostic } from "../composables/browserDiagnosticBuffer";
import { droPosition, homedGroup } from '../domain/droPosition';

const state = useCncMachineState();
const { profile } = useCncSettings();
const zeroTracker = createWorkZeroMarkers();
const zeroed = ref<string[]>([]);
const zeroBusy = ref(false);
const zeroContext = computed(() => JSON.stringify([state.connected.value, state.workplace.value, ['HALTED', 'STARTING', 'UPDATING'].includes(state.machineStatus.value), state.driverEvents.value.filter(item => item.state === 'FAULT' || item.state === 'REHOME'), Object.entries(profile.value.actions).filter(([id]) => id.startsWith('zero.'))]));
function refreshMarkers() { zeroed.value = zeroTracker.observe(zeroContext.value, state.connected.value ? state.visibleAxes.value : [], performance.now()); }
watch(() => [zeroContext.value, state.visibleAxes.value], refreshMarkers, { deep: true, immediate: true });
onUnmounted(() => zeroTracker.clear());
const letters = computed(() => (["X", "Y", "Z", "A"] as const).filter((letter) => profile.value.axes[letter]));
const readouts = computed(() => letters.value.map(letter => droPosition(letter, state.visibleAxes.value, state.connected.value, state.driverEvents.value, state.driverFaults.value, state.machineStatus.value)));
const homingLetters = computed(() => letters.value.filter((letter) => letter !== "A"));
const xyHomed = computed(() => homedGroup(state.visibleAxes.value, ["X", "Y"]));

function displayedPosition(value: number | null, letter: string | undefined) {
  return formatPosition(value === null ? null : letter !== "A" && statusDisplayUnits.value === "in" ? value / 25.4 : value, letter === "A" ? 2 : statusDisplayUnits.value === "in" ? 4 : 3);
}

function availability(id: CncActionId) {
  let action = profile.value.actions[id];
  if (id.startsWith("zero.")) {
    if (zeroBusy.value) return { available: false, reason: "Work zero request pending" };
    try { action = zeroActionForWorkplace(action, state.workplace.value); }
    catch (error) { return { available: false, reason: error instanceof Error ? error.message : String(error) }; }
  }
  return evaluateActionAvailability(action.enabled, action.policy, state.availabilitySnapshot.value);
}

async function run(id: CncActionId, label: string) {
  if (!availability(id).available) return;
  const affected = id.endsWith('.xy') ? ['X', 'Y'] : [id.split('.')[1].toUpperCase()];
  if (id.startsWith('home.')) { zeroTracker.clear(affected); refreshMarkers(); }
  if (!id.startsWith('zero.')) { await sendConfiguredAction(profile.value.actions[id], label); return; }
  zeroBusy.value = true;
  const ticket = zeroTracker.begin(affected, zeroContext.value, performance.now()); refreshMarkers();
  try {
    const action = zeroActionForWorkplace(profile.value.actions[id], state.workplace.value);
    const sent = await sendConfiguredAction(action, `${label} ${state.workplace.value}`);
    zeroTracker.acknowledge(ticket, sent); refreshMarkers();
  } catch (error) { zeroTracker.acknowledge(ticket, false); recordDiagnostic('command', error instanceof Error ? error.message : String(error)); }
  finally { zeroBusy.value = false; }
}
</script>

<template>
  <section class="dro-panel">
    <div class="dro-head"><span>HOMING</span><span>AXIS</span><span>WORK POS</span><span>MACH POS</span></div>
    <div class="dro-body" :style="{ '--axis-count': String(letters.length) }">
      <div class="button-cluster homing-cluster">
        <button class="vertical-button" :class="{ homed: xyHomed }" :disabled="!availability('home.xy').available" :title="availability('home.xy').reason ?? undefined" @click="run('home.xy', 'Home XY')">XY</button>
        <button v-for="letter in homingLetters" :key="letter" :class="{ homed: state.visibleAxes.value.find(axis => axis.letter.toUpperCase() === letter)?.homed }" :disabled="!availability(`home.${letter.toLowerCase()}` as CncActionId).available" :title="availability(`home.${letter.toLowerCase()}` as CncActionId).reason ?? undefined" @click="run(`home.${letter.toLowerCase()}` as CncActionId, `Home ${letter}`)">{{ letter }}</button>
      </div>
      <div class="button-cluster zero-cluster">
        <button class="vertical-button" :class="{ zeroed: zeroed.includes('X') && zeroed.includes('Y') }" :disabled="!availability('zero.xy').available" :title="availability('zero.xy').reason ?? undefined" @click="run('zero.xy', 'Zero XY')">XY₀</button>
        <button v-for="letter in letters" :key="letter" :class="{ zeroed: zeroed.includes(letter) }" :disabled="!availability(`zero.${letter.toLowerCase()}` as CncActionId).available" :title="availability(`zero.${letter.toLowerCase()}` as CncActionId).reason ?? undefined" @click="run(`zero.${letter.toLowerCase()}` as CncActionId, `Zero ${letter}`)">{{ letter }}₀</button>
      </div>
      <div class="position-column work-column">
        <span v-for="row in readouts" :key="row.letter" class="position-cell" :class="{ unverified: row.reason }" :aria-label="`${row.letter} work position: ${row.reason ?? displayedPosition(row.work, row.letter)}`"><b>{{ row.reason ? '—' : displayedPosition(row.work, row.letter) }}</b><small v-if="row.reason || row.relative" class="position-reason">{{ row.reason ?? "RELATIVE" }}</small></span>
      </div>
      <div class="position-column machine-column">
        <span v-for="row in readouts" :key="row.letter" class="position-cell" :class="{ unverified: row.reason }" :aria-label="`${row.letter} machine position: ${row.reason ?? displayedPosition(row.machine, row.letter)}`"><b>{{ row.reason ? '—' : displayedPosition(row.machine, row.letter) }} <small v-if="!row.reason">{{ row.letter === "A" ? "deg" : statusDisplayUnits }}</small></b><small v-if="row.reason || row.relative" class="position-reason">{{ row.reason ?? "RELATIVE" }}</small></span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dro-panel { height: 100%; padding: 10px 12px; border: 2px solid #55595c; border-radius: 10px; background: #020303; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; }
.dro-head,.dro-body { display: grid; grid-template-columns: 165px 165px minmax(190px,1fr) minmax(210px,1fr); gap: 8px; }.dro-head { height: 40px; align-items: center; border-bottom: 4px solid #333; color: #f2f4f5; font-size: 1.35rem; }.dro-head span { height: 32px; border-right: 4px solid #333; text-align: center; }.dro-head span:last-child { border: 0; }.dro-body { height: calc(100% - 44px); padding-top: 8px; }
.button-cluster { display: grid; grid-template-columns: 66px 1fr; grid-template-rows: repeat(var(--axis-count), 1fr); gap: 6px; padding-right: 8px; border-right: 4px solid #333; }.button-cluster button { min-height: 0; border: 3px solid #ff7900; border-radius: 10px; background: #080a0c; color: #fff; font: 700 1.55rem ui-monospace, "Cascadia Mono", Consolas, monospace; touch-action: manipulation; }.button-cluster .vertical-button { grid-row: 1 / 3; writing-mode: vertical-rl; transform: rotate(180deg); letter-spacing: .06em; }.button-cluster button:not(.vertical-button) { grid-column: 2; }.button-cluster button.homed { border-color: #76b94e; color: #76b94e; }.button-cluster button:disabled { opacity: .58; }.button-cluster button:not(:disabled):active { filter: brightness(1.4); }
.position-column { display: grid; grid-template-rows: repeat(var(--axis-count),minmax(0,1fr)); min-height:0; align-items: center; border-right: 4px solid #333; font-variant-numeric: tabular-nums; }.position-column span { min-width: 0; padding-right: 14px; text-align: right; white-space: nowrap; }.work-column { color: #00bfc9; font-size: clamp(1.9rem,2.25vw,2.8rem); }.machine-column { border: 0; color: #fff; font-size: clamp(1.25rem,1.65vw,2rem); }.machine-column small { display: inline-block; min-width: 42px; font-size: 1rem; }
@media (max-width: 800px) { .dro-head,.dro-body { grid-template-columns: 125px 125px 1fr 1fr; }.dro-head { font-size: .85rem; }.button-cluster { grid-template-columns: 52px 1fr; }.button-cluster button { font-size: 1.1rem; } }
</style>

<style scoped>
.zero-cluster button.zeroed { border-color:#00cbd5; }
.position-column .position-cell { min-height:0; height:100%; display:flex; flex-direction:column; justify-content:center; align-items:flex-end; gap:4px; }
.position-cell b { font:inherit; line-height:1; }.position-cell.unverified { color:#d9a45b; }
.position-column .position-cell .position-reason { min-width:0; font:700 clamp(.65rem,.75vw,.9rem) ui-monospace,Consolas,monospace; white-space:normal; line-height:1.15; text-align:right; }
</style>
