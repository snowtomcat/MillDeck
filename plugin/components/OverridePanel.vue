<script setup lang="ts">
import { computed, ref, watch, type Ref } from "vue";
import { formatNumeric, stepNumeric } from '../domain/numericDisplay';

import { useCncSettings } from "../composables/useCncSettings";
import { useCncMachineState } from "../composables/useCncMachineState";
import { cloneProfile, resolveSpindleOverrideCode } from "../domain/machineProfile";
import { submitCncCode as sendCncCode } from "../infrastructure/dwc/commandAdapter";
import { LAB_MODE } from "../lab/labState";
import { evaluateActionAvailability, FEED_OVERRIDE_POLICY, type ActionAvailabilityPolicy } from "../domain/actionPolicy";

interface OverrideRow {
  id: "jog" | "feed" | "spindle";
  label: string;
  unit: string;
  value: Ref<number | null>;
  step: number;
  min: number;
  max: number;
  command: (value: number) => string;
  policy: ActionAvailabilityPolicy | null;
  enabled: boolean;
}

const state = useCncMachineState();
const { profile, profileError } = useCncSettings();
const jogFeed = ref(profile.value.jog.xyFeed);
const feedOverride = ref(state.feed.value.overridePercent);
const spindleOverride = ref<number | null>(state.spindle.value.rpm);

watch(() => profile.value.jog.xyFeed, value => { jogFeed.value = value; });
watch(() => state.feed.value.overridePercent, value => { feedOverride.value = value; });
watch(() => state.spindle.value.rpm, value => { spindleOverride.value = value; });

const rows = computed<OverrideRow[]>(() => [
  { id: "jog", label: "JOG FEED", unit: "mm/min", value: jogFeed, step: profile.value.jog.xyFeedStep, min: profile.value.jog.xyFeedMin, max: profile.value.jog.xyFeedMax, command: (value) => `LAB JOG_FEED=${value}`, policy: null, enabled: profile.value.jog.enabled },
  { id: "feed", label: "FEED OVERRIDE", unit: "%", value: feedOverride, step: 5, min: 10, max: 200, command: (value) => `M220 S${value}`, policy: FEED_OVERRIDE_POLICY, enabled: true },
  { id: "spindle", label: "SPINDLE OVERRIDE", unit: "rpm", value: spindleOverride, step: profile.value.spindleOverride.stepRpm, min: profile.value.spindleOverride.minRpm, max: profile.value.spindleOverride.maxRpm, command: (value) => value === 0 ? "M5" : resolveSpindleOverrideCode(profile.value.spindleOverride, value), policy: profile.value.spindleOverride.policy, enabled: profile.value.spindleOverride.enabled },
]);

function rowAvailability(row: OverrideRow) {
  if (profileError.value) return { available: false, reason: `Profile rejected: ${profileError.value}` };
  if (!row.enabled) return { available: false, reason: "Disabled in CNC profile" };
  if (row.value.value === null) return { available: false, reason: "Current value is unknown" };
  if (!Number.isFinite(row.value.value)) return { available: false, reason: 'Current value is invalid' };
  if (row.policy === null) return { available: true, reason: null };
  return evaluateActionAvailability(true, row.policy, state.availabilitySnapshot.value);
}

function adjust(row: OverrideRow, direction: -1 | 1) {
  if (!rowAvailability(row).available || row.value.value === null) return;
  const next = stepNumeric(row.value.value, row.step, direction, row.min, row.max);
  if (next === null) return;
  row.value.value = next;
  if (row.id === "jog") {
    const updated = cloneProfile(profile.value);
    updated.jog.xyFeed = next;
    profile.value = updated;
    if (LAB_MODE) void sendCncCode(row.command(next), `${row.label} ${next} ${row.unit}`);
  } else {
    void sendCncCode(row.command(next), `${row.label} ${next} ${row.unit}`, row.policy ?? undefined);
  }
}
</script>

<template>
  <section class="override-panel">
    <div class="legend">OVERRIDES</div>
    <div v-for="row in rows" :key="row.id" class="override-row">
      <div class="label">{{ row.label }}, <small>{{ row.unit }}</small></div>
      <div class="controls">
        <button :disabled="!rowAvailability(row).available || (row.value.value !== null && row.value.value <= row.min)" :title="rowAvailability(row).reason ?? undefined" @click="adjust(row, -1)">−</button>
        <output :title="formatNumeric(row.value.value)">{{ formatNumeric(row.value.value) }}</output>
        <button :disabled="!rowAvailability(row).available || (row.value.value !== null && row.value.value >= row.max)" :title="rowAvailability(row).reason ?? undefined" @click="adjust(row, 1)">+</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.override-panel { position: relative; margin-top: 5px; padding: 18px 18px 12px; border: 2px solid #55595c; border-radius: 10px; background: #020303; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; }.legend { position: absolute; top: -10px; left: 50%; min-width: 118px; padding: 0 12px; transform: translateX(-50%); background: #050607; color: #fff; text-align: center; font: 700 .82rem ui-monospace, "Cascadia Mono", Consolas, monospace; line-height: 1; }.override-row { margin-bottom: 16px; }.label { margin-bottom: 7px; color: #c3d4df; font: 800 1.05rem ui-monospace, "Cascadia Mono", Consolas, monospace; letter-spacing: 0; }.label small { font-size: 1.08rem; }.controls { display: grid; grid-template-columns: 58px minmax(0,1fr) 58px; gap: 10px; }.controls button { min-height: 60px; border: 2px solid #40888d; border-radius: 8px; background: #17191b; color: #fff; font: 900 2rem ui-monospace, "Cascadia Mono", Consolas, monospace; touch-action: manipulation; }.controls output { min-width:0; overflow:hidden; display: flex; align-items: center; justify-content: center; border: 2px solid #55595c; border-radius: 8px; color: #fff; font: 800 1.65rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.controls button:disabled { opacity: .45; }.controls button:not(:disabled):active { transform: translateY(2px); background: #19494d; border-color: #00bfc9; }
</style>
