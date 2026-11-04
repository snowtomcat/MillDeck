<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useCncSettings } from '../composables/useCncSettings';
import { useCncMachineState } from '../composables/useCncMachineState';
import { freshResetModel, requestDriverReset, resetInProgress } from '../infrastructure/dwc/driverResetAdapter';
import { assertResetAdmission, resetFeedbackMapping, resetReadback } from '../domain/driverReset';
import { activeSharedDriverEvents } from '../composables/useSharedDriverEvents';
const emit = defineEmits<{ close: [] }>();
const { profile } = useCncSettings(), state = useCncMachineState();
const dialog = ref<HTMLDialogElement | null>(null), closeButton = ref<HTMLButtonElement | null>(null);
const snapshot = ref<any>(null), loading = ref(false), message = ref(''), selected = ref(''), verified = ref(false);
let expires = 0;
const rows = computed(() => ['X', 'Y', 'Z', 'A'].map(axis => {
  const binding = profile.value.driverReset.axes.find(item => item.axis === axis);
  const mapping = binding && resetFeedbackMapping(binding, profile.value.driverEvents, Boolean(activeSharedDriverEvents()));
  const configured = profile.value.driverReset.enabled && binding?.enabled && mapping;
  let denial = 'Read fresh controller feedback before resetting.';
  if (configured && snapshot.value) {
    try { assertResetAdmission(snapshot.value, binding, mapping); denial = ''; }
    catch (error) { denial = error instanceof Error ? error.message : String(error); }
  }
  const reading = binding && mapping && snapshot.value ? resetReadback(snapshot.value, binding, mapping) : null;
  return { axis, configured, denial, label: reading?.known ? reading.clear ? reading.rehome ? 'HOME REQUIRED' : 'Physical status clear' : `Driver status: ${reading.statuses.join(' / ')}` : state.driverEvents.value.find(item => item.axis === axis)?.state ?? 'NOT MAPPED' };
}));
const canConfirm = computed(() => !!selected.value && verified.value && state.connected.value && state.machineStatus.value === 'IDLE' && rows.value.some(row => row.axis === selected.value && row.configured && !row.denial) && !resetInProgress.value);
watch(() => JSON.stringify([state.connected.value, state.machineStatus.value, profile.value.driverReset, profile.value.driverEvents, !profile.value.driverEvents.enabled && Boolean(activeSharedDriverEvents())]), () => { selected.value = ''; verified.value = false; snapshot.value = null; });
async function refresh() {
  loading.value = true; selected.value = ''; verified.value = false;
  try { snapshot.value = await freshResetModel(); message.value = 'Snapshot read. Reset checks a new snapshot again before execution.'; }
  catch (error) { snapshot.value = null; message.value = String(error); }
  finally { loading.value = false; }
}
function choose(axis: string) { selected.value = axis; verified.value = false; expires = performance.now() + 30000; message.value = ''; }
async function confirm() {
  if (!canConfirm.value) return;
  if (performance.now() > expires) { selected.value = ''; message.value = 'Confirmation expired. Select the axis again.'; return; }
  const axis = selected.value; selected.value = ''; verified.value = false;
  try { message.value = await requestDriverReset(axis); }
  catch (error) { message.value = error instanceof Error ? error.message : String(error); }
  snapshot.value = null;
}
onMounted(() => { dialog.value?.showModal(); closeButton.value?.focus(); void refresh(); });
</script>
<template>
  <Teleport to="body"><dialog ref="dialog" class="driver-recovery" aria-labelledby="driver-recovery-title" @cancel.prevent="!resetInProgress && emit('close')">
    <h2 id="driver-recovery-title">DRIVER RECOVERY</h2>
    <p>Reset briefly disables motor holding torque. Support the axis, especially Z. Homing is a separate action.</p>
    <div v-for="row in rows" :key="row.axis" class="driver-row"><strong>{{ row.axis === 'Y' ? 'Y1 + Y2' : row.axis }}</strong><span>{{ row.label }}</span><button v-if="row.configured" type="button" :disabled="loading || resetInProgress || !state.connected.value || !!row.denial" :title="row.denial" @click="choose(row.axis)">RESET {{ row.axis === 'Y' ? 'Y DRIVERS' : row.axis }}</button><span v-if="row.configured && row.denial">{{ row.denial }}</span></div>
    <p v-if="!rows.some(row => row.configured)">Manual reset unavailable. Enable an axis with a reviewed reset binding and feedback mapping in CNC Settings.</p>
    <section v-if="selected" class="reset-confirm"><h3>RESET {{ selected === 'Y' ? 'BOTH Y DRIVERS' : selected }}?</h3><label><input v-model="verified" type="checkbox">I inspected the fault and supported the axis.</label><button type="button" :disabled="!canConfirm" @click="confirm">CONFIRM RESET</button></section>
    <p role="status" class="reset-result">{{ resetInProgress ? 'Reset pending — do not issue other commands.' : message }}</p>
    <p>After reset: HOME / SQUARE REQUIRED. No automatic homing or job resume.</p>
    <footer><button type="button" :disabled="loading || resetInProgress" @click="refresh">REFRESH STATUS</button><button ref="closeButton" type="button" :disabled="resetInProgress" @click="emit('close')">CLOSE</button></footer>
  </dialog></Teleport>
</template>
<style scoped>
.driver-recovery { position:fixed; inset:0; margin:auto; box-sizing:border-box; width:min(800px,calc(100vw - 32px)); max-height:90vh; overflow:auto; padding:26px; border:2px solid #00cbd5; border-radius:12px; background:#10171c; color:#fff; font:500 1.2rem ui-monospace,Consolas,monospace; }.driver-recovery::backdrop { background:#000b; }h2 { color:#00cbd5; margin-top:0; }p { line-height:1.45; }.driver-row { display:grid; grid-template-columns:90px minmax(0,1fr) 180px; align-items:center; gap:12px; margin:12px 0; }button { min-height:52px; padding:10px; border:2px solid #ff8a00; border-radius:6px; background:#17232c; color:#fff; font:inherit; }button:disabled { opacity:.4; cursor:not-allowed; }.reset-confirm { border:2px solid #ff8a00; padding:16px; }.reset-confirm label { display:flex; align-items:center; gap:14px; margin-bottom:16px; }.reset-confirm input { width:28px; height:28px; }.reset-result { color:#ffd16a; overflow-wrap:anywhere; }footer { display:flex; justify-content:flex-end; gap:16px; }@media(max-width:650px) { .driver-row { grid-template-columns:55px 1fr; }.driver-row button { grid-column:2; } }
</style>
