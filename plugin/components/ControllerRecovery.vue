<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useDriverEmergency } from '../composables/useDriverEmergency';
import { recoverController, controllerRecoveryBusy } from '../infrastructure/dwc/controllerRecoveryAdapter';
import { faultEvidence } from '../domain/driverEmergency';
import { discoverAxisDrivers, driverId, nativeDriverStatus, type DriverModel } from '../domain/driverDiscovery';
const emergency = useDriverEmergency();
const dialog = ref<HTMLDialogElement | null>(null), close = ref<HTMLButtonElement | null>(null);
const confirmed = ref(false), message = ref('');
const cause = computed(() => emergency.connected.value ? faultEvidence(emergency.model.value).filter(item => item.source === 'controller-event').map(item => item.label).join(', ') : '');
const rows = computed(() => ['X','Y','Z','A'].flatMap(axis => {
  const model = emergency.connected.value ? emergency.model.value as DriverModel : null;
  const ids = discoverAxisDrivers(model, axis);
  if (!ids) return [{label:axis,id:'',physical:'UNKNOWN',reported:emergency.history.value.some(item=>item.axis===axis)}];
  return ids.map((id,index)=>({label:ids.length>1 ? axis+(index+1):axis,id:driverId(id),
    physical:nativeDriverStatus(model!,id)===0 ? 'CLEAR' : nativeDriverStatus(model!,id)===512 ? 'FAULT':'UNKNOWN',
    reported:emergency.history.value.some(item=>item.board===id.board&&item.driver===id.driver)}));
}));
watch(() => [emergency.halted.value, JSON.stringify(faultEvidence(emergency.model.value).filter(item => item.source === 'controller-event'))] as const, async ([halted]) => { confirmed.value=false; if(halted) { await nextTick(); if(!dialog.value?.open) dialog.value?.showModal(); close.value?.focus({preventScroll:true}); if (dialog.value) dialog.value.scrollTop=0; } }, {immediate:true});
watch(emergency.connected,()=>{confirmed.value=false;});
async function recover() {
  if(!confirmed.value || !emergency.halted.value) return;
  confirmed.value=false;
  try { message.value=await recoverController(true); } catch(error) { message.value=error instanceof Error?error.message:String(error); }
}
onBeforeUnmount(()=>dialog.value?.close());
</script>
<template>
 <div v-if="emergency.halted.value || emergency.history.value.length" class="halt-banner" role="status">
  <strong>{{ emergency.halted.value ? 'CONTROLLER HALTED' : 'REPORTED DRIVER FAULT — REVIEW RECOVERY' }}</strong>
  <span v-if="cause">{{ cause }}</span>
  <button type="button" @click="dialog?.showModal()">{{ emergency.halted.value ? 'RECOVER CONTROLLER' : 'FAULT DETAILS' }}</button>
 </div>
 <Teleport to="body"><dialog ref="dialog" class="controller-recovery" aria-labelledby="controller-recovery-title" @cancel.prevent="!controllerRecoveryBusy && dialog?.close()">
  <h2 id="controller-recovery-title">{{ emergency.halted.value ? 'CONTROLLER HALTED' : 'DRIVER FAULT HISTORY' }}</h2>
  <p v-if="cause">Reported driver event: {{cause}}. This report alone does not establish the cause of HALT.</p>
  <p>{{ emergency.halted.value ? 'RRF is HALTED. Motor holding torque may be off. The controller has not been restarted.' : 'Reported events are retained history, not proof of a current physical alarm.' }}</p>
  <p>Inspect the machine and support the axes, especially Z. Check the external spindle separately. Position is not trusted.</p>
  <div class="halt-driver-list"><div v-for="row in rows" :key="row.label"><strong>{{ row.label }}</strong><span>{{ row.reported ? 'FAULT REPORTED' : 'No retained fault' }}</span><span>Physical status: <b :class="row.physical.toLowerCase()">{{ row.physical }}</b> {{ row.id }}</span></div></div>
  <p v-if="!emergency.connected.value">Disconnected: current hardware state is not verified.</p>
  <template v-if="emergency.halted.value"><label><input v-model="confirmed" type="checkbox" :disabled="controllerRecoveryBusy">I inspected the fault, secured the machine and understand that recovery restarts RRF and runs its startup configuration.</label>
  <p>A persistent driver fault may halt the controller again. No automatic Home, Square, Resume or spindle start will be requested.</p>
  <button type="button" :disabled="!confirmed || controllerRecoveryBusy" @click="recover">RECOVER CONTROLLER — RESTART RRF</button></template>
  <p role="status">{{ controllerRecoveryBusy ? 'Recovery pending. Do not issue other commands.' : message }}</p>
  <p><strong>HOME / SQUARE REQUIRED.</strong> Restore position separately before motion.</p>
  <button ref="close" type="button" :disabled="controllerRecoveryBusy" @click="dialog?.close()">CLOSE</button>
 </dialog></Teleport>
</template>
<style scoped>
.halt-banner{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px;background:#441c20;color:#fff;font-size:1rem}.halt-banner button{margin-left:auto}.controller-recovery{box-sizing:border-box;width:min(760px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;border:2px solid #ff8188;border-radius:12px;background:#10171c;color:#fff;padding:20px;font:500 1rem/1.45 ui-monospace,Consolas,monospace}.controller-recovery::backdrop{background:#000b}h2{font-size:1.3rem;color:#ff8188}p{overflow-wrap:anywhere}.halt-driver-list>div{display:grid;grid-template-columns:42px minmax(140px,1fr) minmax(200px,1.5fr);gap:4px 12px;border:1px solid #52606a;padding:10px;margin:8px 0}@media(max-width:620px){.halt-driver-list>div{grid-template-columns:42px 1fr}.halt-driver-list>div>span:last-child{grid-column:2}}.fault{color:#ff8188}.clear{color:#67e59c}label{display:flex;align-items:center;gap:12px}input{width:28px;height:28px;flex:none}button{min-height:48px;padding:8px 12px;background:#17232c;color:#fff;border:2px solid #ff8a00;border-radius:6px;font:inherit}button:disabled{opacity:.5}button:focus-visible,input:focus-visible{outline:2px solid #00cbd5;outline-offset:3px}
</style>
