import { computed, ref, watch } from 'vue';
import { useMachineStore } from '@/stores/machine';
import { emergencyConnected, emergencyModel, emergencyPolicy } from '../infrastructure/dwc/controllerRecoveryAdapter';
import { controllerStatus, faultEvidence, mergeFaultEvidence, type FaultEvidence } from '../domain/driverEmergency';
import { LAB_MODE } from '../lab/labState';
const history = ref<FaultEvidence[]>([]);
let owner = '';
function identity(): string { return LAB_MODE ? 'mock-lab' : String(useMachineStore().connector?.hostname ?? ''); }
export function useDriverEmergency() {
  const model = computed(emergencyModel), connected = computed(emergencyConnected);
  const halted = computed(() => connected.value && controllerStatus(model.value) === 'halted');
  watch(() => [identity(), connected.value, JSON.stringify(faultEvidence(model.value))], () => {
    const key = identity();
    if (!connected.value || owner !== key) emergencyPolicy.value = {enabled:null, verified:false, message:'Controller connection changed; check setup again'};
    if (!key) { history.value = []; owner = ''; return; }
    if (owner !== key) {
      owner = key; history.value = [];
      try { const saved: unknown = JSON.parse(sessionStorage.getItem('dwccnc.driverFaultHistory:' + key) ?? '[]');
        if (Array.isArray(saved)) history.value = saved.filter((item): item is FaultEvidence => item !== null && typeof item === 'object' &&
          typeof item.axis === 'string' && typeof item.label === 'string' && Number.isInteger(item.board) && item.board >= 0 && Number.isInteger(item.driver) && item.driver >= 0 && ['physical','controller-event'].includes(item.source) && Number.isSafeInteger(item.sequence) && item.sequence >= 0).slice(0,32);
      } catch { /* Unavailable storage does not change controller policy. */ }
    }
    if (connected.value) {
      history.value = mergeFaultEvidence(history.value, faultEvidence(model.value)).slice(-32);
      try { sessionStorage.setItem('dwccnc.driverFaultHistory:' + key, JSON.stringify(history.value)); } catch { /* Memory-only history. */ }
    }
  }, {immediate:true});
  return {model, connected, halted, history};
}
