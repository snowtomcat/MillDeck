<script setup lang="ts">
import { computed } from "vue";
import { commandFeedback } from "../infrastructure/dwc/commandAdapter";
import { dwcVersion, pluginVersion } from "../domain/buildInfo";
import { useCncLab } from "./labState";
const lab = useCncLab();
const scenarioItems = lab.scenarios.map(item => ({ title: item.label, value: item.id }));
const description = computed(() => lab.selectedScenario.value.description);
const producerControls = ["freeze", "fail", "disconnect", "reconnect", "restart", "resume"] as const;
</script>

<template>
  <div class="lab-bar"><strong>LAB / NO MACHINE<small>DWC {{ dwcVersion }} · Plugin {{ pluginVersion }}</small></strong><v-select :model-value="lab.selectedScenarioId.value" :items="scenarioItems" aria-label="Object Model fixture" density="compact" hide-details @update:model-value="lab.selectScenario" /><span class="lab-message" :class="{ failed: commandFeedback?.failed }" role="status">{{ commandFeedback?.message ?? description }}</span>
    <div v-if="lab.selectedScenario.value.driverFaultFixture" class="producer-controls" aria-label="Synthetic producer controls"><b>MOCK PRODUCER · {{ lab.producerLabel.value }}</b><button v-for="action in producerControls" :key="action" type="button" @click="lab.controlProducer(action)">{{ action.toUpperCase() }}</button></div>
    <div v-if="lab.selectedScenario.value.driverFaultFixture" class="producer-controls" aria-label="Synthetic manual recovery">
      <b>MOCK RECOVERY · {{ lab.recoveryPhase.value }}</b>
      <button type="button" @click="lab.controlRecovery('request')">Request mock reset</button>
      <button type="button" :disabled="lab.recoveryPhase.value !== 'CONFIRM RESET'" @click="lab.controlRecovery('confirm')">Confirm mock reset</button>
      <button type="button" :disabled="lab.recoveryPhase.value !== 'HOME REQUIRED'" @click="lab.controlRecovery('home')">Start mock homing</button>
      <button type="button" :disabled="!['RESET PENDING', 'HOME PENDING'].includes(lab.recoveryPhase.value)" @click="lab.controlRecovery('success')">Producer success</button>
      <button type="button" :disabled="!['RESET PENDING', 'HOME PENDING'].includes(lab.recoveryPhase.value)" @click="lab.controlRecovery('failure')">Producer failure</button>
      <button type="button" @click="lab.controlRecovery('cancel')">Cancel recovery</button>
      <span>{{ lab.recoveryReason.value }}</span>
    </div>
  </div>
</template>

<style scoped>
.producer-controls { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: .8rem; }.producer-controls button { padding: 6px 10px; border: 1px solid #ff7900; border-radius: 4px; color: #ffbf57; background: #17191b; }
.lab-bar { display: grid; grid-template-columns: 170px 260px 1fr; min-height: 42px; align-items: center; gap: 10px; padding: 3px 10px; border: 1px solid #ff7900; background: #2a1604; color: #d7c1a0; }.lab-bar strong small { display: block; font-size: .66rem; }.lab-bar strong { color: #ffb347; }.lab-bar .lab-message.failed { color:#fff; background:#4c111b; white-space:normal; overflow-wrap:anywhere; }.lab-bar span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .8rem; }
@media (max-width: 800px) { .lab-bar { grid-template-columns: 1fr; }.lab-bar span:not(.lab-message) { display: none; } }
</style>
