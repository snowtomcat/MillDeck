<script setup lang="ts">
import { computed } from 'vue';
import type { ActionAvailabilityPolicy } from '../domain/actionPolicy';
const props = defineProps<{ policy: ActionAvailabilityPolicy; confirm?: boolean; mandatory?: boolean; name: string; confirmationEditable?: boolean }>();
const emit = defineEmits<{ 'update:confirm': [value: boolean] }>();
const states = computed(() => [...new Set(['idle','processing','paused','pausing','resuming','simulating','changingTool','busy','cancelling','off',...props.policy.allowedStatuses])]);
</script>
<template>
 <div class="policy-editor">
  <fieldset><legend>Allowed machine states</legend><div class="checks"><label v-for="status in states" :key="status"><input v-model="policy.allowedStatuses" type="checkbox" :value="status" :aria-label="`${name}: allow ${status}`">{{ status }}</label></div></fieldset>
  <fieldset><legend>Required homed axes</legend><div class="checks"><label v-for="axis in ['X','Y','Z','A']" :key="axis"><input v-model="policy.requiredHomedAxes" type="checkbox" :value="axis" :aria-label="`${name}: require homed ${axis}`">{{ axis }}</label></div></fieldset>
  <div class="checks"><label><input v-model="policy.requiresJob" type="checkbox" :aria-label="`${name}: require loaded job`">Require loaded job</label><label v-if="confirmationEditable"><input type="checkbox" :checked="mandatory || confirm" :disabled="mandatory" @change="emit('update:confirm', ($event.target as HTMLInputElement).checked)">{{ mandatory ? 'Confirmation mandatory' : 'Ask for confirmation' }}</label></div>
 </div>
</template>
<style scoped>
.policy-editor { padding:18px; background:#1b2022; border-radius:4px; display:grid; gap:16px; font-size:16px; }fieldset {border:0;padding:0;}legend {color:#c7cbcd; font-weight:600; margin-bottom:6px;}.checks {display:flex;flex-wrap:wrap;gap:6px 22px;}.checks label{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;}input{accent-color:#00b8bd;width:19px;height:19px;}label:has(input:disabled){cursor:default;}
</style>
