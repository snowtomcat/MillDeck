<script setup lang="ts">
import { manualRecoveryPermitted } from '../domain/driverEmergency';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useCncSettings } from '../composables/useCncSettings';
import { useCncMachineState } from '../composables/useCncMachineState';
import { freshResetModel, requestDriverReset, resetInProgress } from '../infrastructure/dwc/driverResetAdapter';
import { discoverAxisDrivers, driverId, nativeDriverStatus } from '../domain/driverDiscovery';
import { assertResetAdmission, resetFeedbackMapping } from '../domain/driverReset';
import { useDriverEmergency } from '../composables/useDriverEmergency';
import { globalValue } from '../domain/modelFeedback';
import { activeSharedDriverEvents } from '../composables/useSharedDriverEvents';
const emergency = useDriverEmergency();
const emit = defineEmits<{ close: [] }>();
const { profile } = useCncSettings(), state = useCncMachineState();
const dialog = ref<HTMLDialogElement | null>(null), closeButton = ref<HTMLButtonElement | null>(null);
const snapshot = ref<any>(null), loading = ref(false), message = ref(''), selected = ref(''), verified = ref(false);
let expires = 0;
const physicalSnapshotFresh = ref(false);
const physicalSnapshotMaxAgeMs = 30_000;
let physicalSnapshotTimer: ReturnType<typeof setTimeout> | undefined;
let snapshotGeneration = 0;

function invalidatePhysicalSnapshot() {
  snapshotGeneration++;
  clearTimeout(physicalSnapshotTimer);
  physicalSnapshotFresh.value = false;
}
const rows = computed(() => ['X', 'Y', 'Z', 'A'].map(axis => {
  const binding = profile.value.driverReset.axes.find(item => item.axis === axis);
  const mapping = binding && resetFeedbackMapping(binding, profile.value.driverEvents, Boolean(activeSharedDriverEvents()));
  const configured = manualRecoveryPermitted(emergency.model.value) && profile.value.experimentalDriverRecovery && profile.value.driverReset.enabled && binding?.enabled && mapping;
  let denial = 'Read fresh controller feedback before resetting.';
  if (configured && physicalSnapshotFresh.value && snapshot.value) {
    // Preview configuration eligibility; the adapter separately requires this attempt's confirmation.
    try { assertResetAdmission(snapshot.value, binding, mapping, profile.value.driverReset.spindleVerification, true); denial = ''; }
    catch (error) { denial = error instanceof Error ? error.message : String(error); }
  }

  const reported = (state.driverEvents.value.find(item => item.axis === axis)
    ?? state.advisoryDriverEvents.value.find(item => item.axis === axis))?.state;
  const historicalFault = emergency.history.value.some(item=>item.axis===axis);
  const reportedLabel = historicalFault ? 'FAULT REPORTED (HISTORY)' : reported === 'FAULT' ? 'FAULT REPORTED'
    : reported === 'REHOME' ? 'REHOME REQUIRED (REPORTED)'
    : reported === 'REPORTED_OK' ? 'OK REPORTED' : '';
  const model = physicalSnapshotFresh.value ? snapshot.value : null;
  const detected = discoverAxisDrivers(model, axis);
  const physical = detected?.map((id, index) => {
    const status = nativeDriverStatus(model, id);
    return {
      label: detected.length > 1 ? axis + (index + 1) : axis,
      id: driverId(id),
      status: status === null ? 'UNSUPPORTED' : status === 512 ? 'FAULT' : status === 0 ? 'CLEAR' : 'UNKNOWN',
    };
  }) ?? [{ label: axis, id: '', status: 'UNKNOWN' }];
  const physicalUnknown = physical.some(driver => driver.status === 'UNKNOWN' || driver.status === 'UNSUPPORTED');
  const paired = axis === 'Y' && detected?.length === 2;
  const resetLabel = paired ? 'Y1 + Y2' : detected && detected.length > 1 ? 'ALL ' + axis + ' DRIVERS' : axis;
  return { axis, name: paired ? 'Y1 + Y2' : axis, resetLabel, configured, denial, reported, reportedLabel,
    physical, physicalUnknown, mapped: Boolean(detected), rehome: model && mapping && globalValue(model, mapping.rehomeGlobal) === true };
}));
const operatorSpindleVerification = computed(() => profile.value.driverReset.spindleVerification === 'operator');
const spindleStoppedConfirmed = ref(false);
const configuredRows = computed(() => rows.value.filter(row => row.configured));
const sharedDenial = computed(() => {
  const [first, ...others] = configuredRows.value;
  if (!first?.denial || !others.length || !others.every(row => row.denial === first.denial)) return '';
  return first.denial;
});
const selectedRow = computed(() => rows.value.find(row => row.axis === selected.value));
const canConfirm = computed(() => !!selected.value && physicalSnapshotFresh.value && verified.value && (!operatorSpindleVerification.value || spindleStoppedConfirmed.value) && state.connected.value && state.machineStatus.value === 'IDLE' && rows.value.some(row => row.axis === selected.value && row.configured && !row.denial) && !resetInProgress.value);
watch(() => JSON.stringify([state.connected.value, state.machineStatus.value, profile.value.driverReset, profile.value.driverEvents, !profile.value.driverEvents.enabled && Boolean(activeSharedDriverEvents())]), () => { selected.value = ''; verified.value = false; spindleStoppedConfirmed.value = false; snapshot.value = null; invalidatePhysicalSnapshot(); });
async function refresh() {
  loading.value = true; selected.value = ''; verified.value = false; spindleStoppedConfirmed.value = false;
  invalidatePhysicalSnapshot();
  const generation = snapshotGeneration;
  try {
    const model = await freshResetModel();
    if (generation !== snapshotGeneration) return;
    snapshot.value = model;
    physicalSnapshotFresh.value = true;
    physicalSnapshotTimer = setTimeout(() => {
      invalidatePhysicalSnapshot(); snapshot.value = null;
      selected.value = ''; verified.value = false; spindleStoppedConfirmed.value = false;
      message.value = 'Snapshot expired. Refresh status before selecting reset.';
    }, physicalSnapshotMaxAgeMs);
    message.value = 'Snapshot read. Reset checks a new snapshot again before execution.';
  }
  catch (error) { snapshot.value = null; message.value = String(error); }
  finally { loading.value = false; }
}
function choose(axis: string) { selected.value = axis; verified.value = false; spindleStoppedConfirmed.value = false; expires = performance.now() + 30000; message.value = ''; }
async function confirm() {
  if (!canConfirm.value) return;
  if (performance.now() > expires) { selected.value = ''; message.value = 'Confirmation expired. Select the axis again.'; return; }
  const axis = selected.value, operatorConfirmed = spindleStoppedConfirmed.value;
  selected.value = ''; verified.value = false; spindleStoppedConfirmed.value = false;
  try { message.value = await requestDriverReset(axis, operatorConfirmed); }
  catch (error) { message.value = error instanceof Error ? error.message : String(error); }
  snapshot.value = null; invalidatePhysicalSnapshot();
}
onMounted(() => { dialog.value?.showModal(); closeButton.value?.focus(); void refresh(); });
onBeforeUnmount(() => { invalidatePhysicalSnapshot(); dialog.value?.close(); });
</script>
<template>
  <Teleport to="body">
    <dialog ref="dialog" class="driver-recovery" aria-labelledby="driver-recovery-title" aria-describedby="driver-recovery-warning" @cancel.prevent="!resetInProgress && emit('close')">
      <header>
        <h2 id="driver-recovery-title">DRIVER RECOVERY</h2>
        <p id="driver-recovery-warning">Reset briefly disables motor holding torque. Support the axis, especially Z. Homing is a separate action.</p>
      </header>

      <div class="recovery-content">
        <p v-if="sharedDenial" id="driver-recovery-shared-denial" class="reset-denial shared-denial">
          <strong>Reset unavailable for {{ configuredRows.map(row => row.name).join(', ') }}</strong>
          <span>{{ sharedDenial }}</span>
        </p>

        <div v-for="row in rows" :key="row.axis" class="driver-row">
          <strong>{{ row.name }}</strong>
          <div class="driver-reading">
            <strong v-if="row.reportedLabel" class="reported-event" :class="{ 'status-fault': row.reported === 'FAULT' }">{{ row.reportedLabel }}</strong>
            <small v-if="!row.mapped">NOT MAPPED</small>
            <span v-for="driver in row.physical" :key="driver.label" class="physical-status">
              {{ row.physical.length > 1 ? driver.label + ' physical status:' : 'Physical status:' }}
              <strong :class="{ 'status-clear': driver.status === 'CLEAR', 'status-fault': driver.status === 'FAULT' }">{{ driver.status }}</strong> <small v-if="driver.id" class="driver-id">({{ driver.id }})</small>
            </span>
            <small v-if="row.physicalUnknown">Current hardware state not verified</small>
            <small v-if="row.rehome">HOME REQUIRED</small>
          </div>
          <button v-if="row.configured" class="axis-reset" type="button"
            :disabled="loading || resetInProgress || !state.connected.value || !!row.denial"
            :aria-describedby="row.denial ? sharedDenial ? 'driver-recovery-shared-denial' : `driver-recovery-denial-${row.axis}` : undefined"
            @click="choose(row.axis)">
            RESET {{ row.resetLabel }}
          </button>
          <p v-if="row.configured && row.denial && !sharedDenial" :id="`driver-recovery-denial-${row.axis}`" class="reset-denial axis-denial">{{ row.denial }}</p>
        </div>

        <p v-if="!configuredRows.length">Manual reset requires Experimental response, profile opt-in and a reviewed reset binding with feedback. Legacy custom configurations retain their existing checks.</p>

        <section v-if="selected" class="reset-confirm">
          <h3>RESET {{ selectedRow?.resetLabel }}?</h3>
          <label><input v-model="verified" type="checkbox">I inspected the fault and supported the axis.</label>
          <label v-if="operatorSpindleVerification"><input v-model="spindleStoppedConfirmed" type="checkbox">I verified the spindle is stopped and it is safe to release this axis.</label>
          <p v-if="operatorSpindleVerification">Spindle stop is operator-confirmed, not verified by telemetry.</p>
          <button type="button" :disabled="!canConfirm" @click="confirm">CONFIRM RESET</button>
        </section>
        <p role="status" class="reset-result">{{ resetInProgress ? 'Reset pending — do not issue other commands.' : message }}</p>
      </div>

      <footer>
        <p>After reset: <strong>HOME / SQUARE REQUIRED.</strong> No automatic homing or job resume.</p>
        <div class="recovery-actions">
          <button type="button" :disabled="loading || resetInProgress" @click="refresh">REFRESH STATUS</button>
          <button ref="closeButton" type="button" :disabled="resetInProgress" @click="emit('close')">CLOSE</button>
        </div>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.driver-recovery {
  position: fixed;
  inset: 0;
  margin: auto;
  box-sizing: border-box;
  width: min(760px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  overflow: hidden;
  padding: 20px;
  border: 2px solid #00cbd5;
  border-radius: 12px;
  background: #10171c;
  color: #fff;
  font: 500 1rem/1.4 ui-monospace, Consolas, monospace;
}

.driver-recovery[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 12px;
}

.driver-recovery::backdrop { background: #000b; }
h2 { color: #00cbd5; margin: 0 0 6px; font-size: 1.35rem; }
h3 { margin: 0 0 8px; }
p { margin: 0; overflow-wrap: anywhere; }

.recovery-content {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  display: grid;
  align-content: start;
  gap: 8px;
}

.driver-row {
  display: grid;
  grid-template-columns: minmax(70px, max-content) minmax(0, 1fr) minmax(0, 152px);
  align-items: center;
  gap: 4px 12px;
  padding: 8px 10px;
  border: 1px solid #384550;
  border-radius: 6px;
}

.driver-reading { min-width: 0; color: #c3ced6; overflow-wrap: anywhere; }
.reported-event, .physical-status { display: block; }
.driver-reading small { display: block; font-size: .8rem; }
.driver-reading .driver-id { display: inline; }
.status-clear { color: #67e59c; }
.status-fault { color: #ff8188; }
.reset-denial, .reset-result { color: #ffd16a; }
.axis-denial { grid-column: 1 / -1; }
.shared-denial { padding: 8px 10px; border: 1px solid #8b6630; border-radius: 6px; }
.shared-denial span { display: block; }
.reset-result:empty { display: none; }

button {
  min-height: 48px;
  min-width: 48px;
  padding: 6px 10px;
  border: 2px solid #ff8a00;
  border-radius: 6px;
  background: #17232c;
  color: #fff;
  font: inherit;
  overflow-wrap: anywhere;
}

button:disabled { color: #9eabb6; border-color: #6f553a; cursor: not-allowed; }
button:focus-visible, input:focus-visible { outline: 2px solid #00cbd5; outline-offset: -3px; }
.reset-confirm { border: 2px solid #ff8a00; padding: 12px; }
.reset-confirm label { display: flex; align-items: center; gap: 8px; min-height: 48px; }
.reset-confirm input { flex: none; width: 28px; height: 28px; }

footer { display: grid; gap: 8px; border-top: 1px solid #384550; padding-top: 8px; }
.recovery-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }

@media (max-width: 480px) {
  .driver-recovery { padding: 12px; }
  .driver-row { grid-template-columns: minmax(70px, max-content) minmax(0, 1fr); }
  .axis-reset { grid-column: 2; justify-self: end; }
}
</style>
