<script lang="ts">
import { ref } from "vue";

// Keep the selection across DWC navigation for the lifetime of this page.
const selectedMultiplier = ref(1);
</script>

<script setup lang="ts">
import { computed } from "vue";

import { useCncMachineState } from "../composables/useCncMachineState";
import { useCncSettings } from "../composables/useCncSettings";
import { submitCncCode as sendCncCode } from "../infrastructure/dwc/commandAdapter";
import { LAB_MODE } from "../lab/labState";
import { evaluateActionAvailability, type ActionAvailabilityPolicy } from "../domain/actionPolicy";

const state = useCncMachineState();
const { profile } = useCncSettings();
const multiplier = computed(() => {
  const allowed = profile.value.jog.multipliers;
  return allowed.includes(selectedMultiplier.value) ? selectedMultiplier.value : Math.min(...(allowed.length ? allowed : [1]));
});
const xyStep = computed(() => profile.value.jog.xyBaseStep * multiplier.value);
const zStep = computed(() => profile.value.jog.zBaseStep * multiplier.value);

const allButtons = [
  { label: "A−", axis: "A", direction: -1, slot: "a-minus" }, { label: "Y+", axis: "Y", direction: 1, slot: "y-plus" }, { label: "A+", axis: "A", direction: 1, slot: "a-plus" }, { label: "Z+", axis: "Z", direction: 1, slot: "z-plus" },
  { label: "X−", axis: "X", direction: -1, slot: "x-minus" }, { label: "Y−", axis: "Y", direction: -1, slot: "y-minus" }, { label: "X+", axis: "X", direction: 1, slot: "x-plus" }, { label: "Z−", axis: "Z", direction: -1, danger: true, slot: "z-minus" },
];
const buttons = computed(() => allButtons);
const multipliers = computed(() => profile.value.jog.multipliers);

function jogPolicy(axis: string): ActionAvailabilityPolicy {
  return {
    allowedStatuses: profile.value.jog.allowedStatuses,
    requiredHomedAxes: profile.value.jog.requireHomedAxis ? [axis] : [],
    requiresJob: false,
  };
}

function jogAvailability(axis: string) {
  if (!profile.value.axes[axis as keyof typeof profile.value.axes]) {
    return { available: false, reason: `Axis ${axis} is disabled in the CNC profile` };
  }
  return evaluateActionAvailability(profile.value.jog.enabled, jogPolicy(axis), state.availabilitySnapshot.value);
}

function formatted(value: number) {
  return Number(value.toFixed(3)).toString();
}

function jog(button: typeof allButtons[number]) {
  const baseStep = button.axis === "Z" ? zStep.value : button.axis === "A" ? profile.value.jog.aBaseStep * multiplier.value : xyStep.value;
  const distance = Number((baseStep * button.direction).toFixed(3));
  const feed = button.axis === "Z" ? profile.value.jog.zFeed : button.axis === "A" ? profile.value.jog.aFeed : profile.value.jog.xyFeed;
  void sendCncCode(`M120\nG91\nG1 ${button.axis}${distance} F${feed}\nM121`, `Jog ${button.label}`, jogPolicy(button.axis));
}

function selectMultiplier(value: number) {
  selectedMultiplier.value = value;
  if (LAB_MODE) void sendCncCode(`LAB JOG_MULTIPLIER=x${value}`, `Jog multiplier x${value}`);
}
</script>

<template>
  <section class="jog-panel">
    <div class="jog-grid">
      <button v-for="button in buttons" :key="button.label" :style="{ gridArea: button.slot }" :class="[`axis-${button.axis.toLowerCase()}`, { danger: button.danger }]" :disabled="!jogAvailability(button.axis).available" :title="jogAvailability(button.axis).reason ?? undefined" @click="jog(button)">{{ button.label }}</button>
    </div>
    <div class="step-row"><div><small>Jog X/Y, mm</small><strong>{{ formatted(xyStep) }}</strong></div><div><small>Jog Z, mm</small><strong>{{ formatted(zStep) }}</strong></div></div>
    <div class="multiplier-row"><button v-for="item in multipliers" :key="item" :class="{ selected: multiplier === item }" :disabled="!profile.jog.enabled" @click="selectMultiplier(item)">×{{ item }}</button></div>
  </section>
</template>

<style scoped>
.jog-panel { display: grid; grid-template-rows: minmax(0, 1fr) 62px 58px; gap: 6px; height: 100%; padding-top: 2px; background: #020303; font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; }.jog-grid { display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(2, 1fr); grid-template-areas: "a-minus y-plus a-plus z-plus" "x-minus y-minus x-plus z-minus"; gap: 8px; min-height: 0; }.jog-grid button { min-height: 0; border: 3px solid #b8b8b8; border-radius: 14px; background: #17191b; color: #fff; font: 500 1.7rem ui-monospace, "Cascadia Mono", Consolas, monospace; touch-action: manipulation; }.jog-grid .axis-x { border-color: #00bfc9; }.jog-grid .axis-y { border-color: #00bfc9; }.jog-grid .axis-z { border-color: #ff7900; }.jog-grid .danger { background: repeating-linear-gradient(135deg,#17191b,#17191b 9px,#8f4900 9px,#8f4900 12px); }
.step-row { display: grid; grid-template-columns: 3fr 1fr; gap: 10px; }.step-row div { display: flex; min-height: 0; flex-direction: column; align-items: center; justify-content: center; border: 2px solid #55595c; border-radius: 8px; }.step-row small { color: #fff; font: 600 .9rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.step-row strong { font: 800 1.55rem ui-monospace, "Cascadia Mono", Consolas, monospace; }.multiplier-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }.multiplier-row button { min-height: 0; border: 3px solid #40888d; border-radius: 9px; background: #17191b; color: #d5e1e5; font: 800 1.2rem ui-monospace, "Cascadia Mono", Consolas, monospace; touch-action: manipulation; }.multiplier-row button.selected { background: #173b3e; color: #7de5e7; border-color: #00bfc9; box-shadow: inset 0 0 0 1px #40888d; }.jog-grid button:disabled,.multiplier-row button:disabled { opacity: .55; }.jog-grid button:not(:disabled):active,.multiplier-row button:not(:disabled):active { transform: translateY(2px); filter: brightness(1.3); }
</style>
