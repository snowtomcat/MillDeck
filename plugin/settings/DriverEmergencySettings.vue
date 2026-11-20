<script setup lang="ts">
import lightSetupText from '../controller/milldeck-light-setup.g?raw';
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { useMachineStore } from '@/stores/machine';
import { LAB_MODE } from '../lab/labState';
import { builtInDriverMonitoring, setBuiltInDriverMonitoring } from '../composables/useStatusDisplay';
import { POLICY_PATH, policyResponse, type FaultResponse } from '../domain/driverEmergency';
import type { SetupPlan } from '../domain/controllerSetup';
import { emergencyPolicy, refreshEmergencyPolicy, saveFaultResponse, emergencyModel, controllerRecoveryBusy } from '../infrastructure/dwc/controllerRecoveryAdapter';
import { inspectManagedSetup, installManagedSetup, activateManagedSetup, inspectCustomSetup, inspectHandlerRestore, restorePreviousHandler, type RestorePlan } from '../infrastructure/dwc/controllerSetupAdapter';
const mode=ref<'managed'|'custom'>('managed'), policyPath=ref(POLICY_PATH), customPath=ref('0:/macros/driver-fault-stop.g');
const emit=defineEmits<{ 'recovery-visible': [visible: boolean] }>();
const choice=ref<'off'|'emergency'|'experimental'>(policyResponse(emergencyModel())==='experimental'?'experimental':'emergency'), choiceTouched=ref(false);
const help=ref('');
const restorePath=ref(''),restorePlan=shallowRef<RestorePlan|null>(null),restoreConfirmed=ref(false);
async function inspectRestore(){inspecting.value=true;restorePlan.value=null;restoreConfirmed.value=false;try{restorePlan.value=await inspectHandlerRestore(restorePath.value);message.value='Review the previous handler below.';}catch(error){message.value=String(error);}finally{inspecting.value=false;}}
async function restore(){try{if(!restorePlan.value)return;const backup=await restorePreviousHandler(restorePlan.value,restoreConfirmed.value);message.value='Previous handler restored. No G-code sent. Saved current handler: '+backup;}catch(error){message.value=String(error);}finally{restorePlan.value=null;restoreConfirmed.value=false;}}
const options=[{value:'off',label:'Off',help:'MillDeck monitoring is off. Existing firmware and custom protection remain independent. If a MillDeck handler is installed, restore the reviewed previous handler before treating controller setup as Off.'},{value:'emergency',label:'Emergency stop (M112)',help:'A confirmed driver fault requests M112 through the controller companion. Restart the controller after resolving the cause. No automatic Home or Resume.'},{value:'experimental',label:'Individual recovery',help:'Individual axis reset without M112. Requires validated bindings and independent safeguards. Paired-axis jog stop is not guaranteed.'}] as const;
watch(choice,value=>emit('recovery-visible',value==='experimental'),{immediate:true});
const displayStatus=computed({get:()=>builtInDriverMonitoring.value,set:(value:boolean)=>setBuiltInDriverMonitoring(value)});
const confirmed=ref(false), message=ref(''), inspecting=ref(false), wizard=ref(false);
const plan=shallowRef<SetupPlan|null>(null), installConfirmed=ref(false), replaceConfirmed=ref(false), activateConfirmed=ref(false);
const busy=computed(()=>controllerRecoveryBusy.value||inspecting.value);
function choose(){choiceTouched.value=true;confirmed.value=false;try{localStorage.setItem(preferenceKey()+':requested',choice.value);}catch{}if(choice.value==='off')setBuiltInDriverMonitoring(false);}
function useVerifiedMode(){if(!choiceTouched.value){const active=emergencyPolicy.value.response;if(active==='emergency'||active==='experimental')choice.value=active;}}
function downloadLightSetup(){
 const url=URL.createObjectURL(new Blob([lightSetupText],{type:'text/plain'}));
 const link=document.createElement('a');link.href=url;link.download='milldeck-light-setup.g';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function preferenceKey(){return 'dwccnc.controllerSetup.v1:'+(LAB_MODE?'mock-lab':String(useMachineStore().connector?.hostname??''));}
function changed(){
 plan.value=null;confirmed.value=false;installConfirmed.value=false;replaceConfirmed.value=false;activateConfirmed.value=false;message.value='';
 emergencyPolicy.value={enabled:null,verified:false,message:'Not checked'};
 try{localStorage.setItem(preferenceKey(),JSON.stringify({mode:mode.value,policyPath:policyPath.value,customPath:customPath.value}));}catch{/* Presentation preferences only. */}
}
async function check(){
 inspecting.value=true;message.value='';confirmed.value=false;
 try{
  if(mode.value==='custom')message.value=await inspectCustomSetup(customPath.value);
  else{await refreshEmergencyPolicy(policyPath.value);useVerifiedMode();}
 }catch(error){message.value=error instanceof Error?error.message:String(error);}finally{inspecting.value=false;}
}
async function inspect(){
 inspecting.value=true;plan.value=null;installConfirmed.value=false;replaceConfirmed.value=false;
 try{plan.value=await inspectManagedSetup(policyPath.value);message.value=plan.value.files.length?'Review the proposed files below. Nothing has been written.':'Files already match. Runtime protection still needs checking.';}
 catch(error){message.value=error instanceof Error?error.message:String(error);}finally{inspecting.value=false;}
}
async function install(){
 if(!plan.value)return;
 try{const backups=await installManagedSetup(plan.value,installConfirmed.value,replaceConfirmed.value);message.value='Files installed and read back. The event handler is connected for future faults. No G-code command was sent. '+(backups.length?'Backups: '+backups.join(', '):'No existing changed files required backup.');plan.value=null;}
 catch(error){message.value=error instanceof Error?error.message:String(error);}finally{plan.value=null;installConfirmed.value=false;replaceConfirmed.value=false;}
}
async function activate(){
 try{await activateManagedSetup(policyPath.value,activateConfirmed.value);useVerifiedMode();message.value='Policy loaded and read back. Physical protective behavior still requires acceptance.';}
 catch(error){message.value=error instanceof Error?error.message:String(error);}finally{activateConfirmed.value=false;}
}
async function apply(){
 try{if(choice.value==='off')throw new Error('Restore the reviewed previous handler before confirming controller setup is Off');await saveFaultResponse(choice.value,confirmed.value,policyPath.value);choiceTouched.value=false;message.value='Controller response saved and read back. Manual reset still requires profile opt-in and validated bindings.';}
 catch(error){message.value=error instanceof Error?error.message:String(error);}finally{confirmed.value=false;}
}
onMounted(()=>{
 try{const requested=localStorage.getItem(preferenceKey()+':requested');if(requested==='off'||requested==='emergency'||requested==='experimental'){choice.value=requested;choiceTouched.value=true;}}catch{}
 try{const saved=JSON.parse(localStorage.getItem(preferenceKey())??'null');if(saved&&['managed','custom'].includes(saved.mode))mode.value=saved.mode;if(typeof saved?.policyPath==='string')policyPath.value=saved.policyPath;if(typeof saved?.customPath==='string')customPath.value=saved.customPath;}catch{/* Defaults remain. */}
});
</script>
<template><section class="emergency-settings">
 <h3>Driver fault response</h3>
 <fieldset class="mode-options"><legend class="sr-only">Driver fault response</legend>
  <div v-for="option in options" :key="option.value" class="mode-row">
   <label><input type="radio" name="driver-fault-response" v-model="choice" :value="option.value" :disabled="busy" @change="choose">{{option.label}}<span v-if="option.value==='emergency'" class="badge">Default</span><span v-if="option.value==='experimental'" class="badge experimental">Experimental</span></label>
   <button type="button" class="help" :aria-label="option.label+' help'" :aria-expanded="help===option.value" @click="help=help===option.value?'':option.value">?</button>
   <p v-if="help===option.value" class="help-text">{{option.help}}</p>
  </div>
 </fieldset>
 <p v-if="choice==='experimental'" class="warning">No M112. Paired axes require independent protection.</p>
 <label class="display-toggle"><input v-model="displayStatus" type="checkbox" role="switch" :disabled="choice==='off'">Show driver status on dashboard</label>
 <p v-if="choice==='experimental'">Recovery remains available in the Machine tab.</p>
 <p v-if="choice==='off'" role="status">Browser monitoring is off. Controller reaction is unchanged. If the MillDeck handler is installed, restore the previous handler in Controller setup.</p>
 <h3>Controller setup</h3>
 <p role="status"><strong>{{mode==='custom'?'Managed externally':emergencyPolicy.verified?(emergencyPolicy.response==='monitor'?'Active: legacy monitor only':emergencyPolicy.response==='experimental'?'Active: Individual recovery':'Active: Emergency stop (M112)'):'Not verified'}}</strong></p>
 <p v-if="choice!==emergencyPolicy.response">Selected mode is not applied to the controller.</p>
 <button type="button" :disabled="busy" @click="check">Check setup</button>
 <button type="button" :disabled="busy" :aria-expanded="wizard" @click="wizard=!wizard">Set up controller</button>
 <template v-if="mode==='managed' && emergencyPolicy.verified && choice!=='off' && choice!==emergencyPolicy.response">
  <label><input v-model="confirmed" type="checkbox" :disabled="busy">I reviewed this machine-wide change.</label>
  <button type="button" :disabled="busy||!confirmed" @click="apply">Apply driver fault mode</button>
 </template>
 <div v-if="wizard" class="setup-method">
  <fieldset><legend>Setup method</legend><label><input type="radio" v-model="mode" value="managed" :disabled="busy" @change="changed">MillDeck setup</label><label><input type="radio" v-model="mode" value="custom" :disabled="busy" @change="changed">Custom setup</label></fieldset>
  <section v-if="choice==='off'">
   <h4>Restore previous handler</h4>
   <p>Choose your saved pre-MillDeck driver-error handler. Review its behavior before restoring. If no previous handler exists, use a separately reviewed removal procedure; no files are deleted here.</p>
   <label>Previous handler backup<input v-model.trim="restorePath" @input="restorePlan=null;restoreConfirmed=false" placeholder="0:/sys/your-reviewed-backup.g"></label>
   <button type="button" :disabled="busy||!restorePath" @click="inspectRestore">Review previous handler</button>
   <template v-if="restorePlan"><pre>{{restorePlan.previous}}</pre><label><input v-model="restoreConfirmed" type="checkbox">I reviewed this previous handler. The machine is stationary and secured; restoring changes future fault handling.</label><button type="button" :disabled="busy||!restoreConfirmed" @click="restore">Back up &amp; restore previous handler</button></template>
   <p>Policy and startup files are retained. They do not handle events by themselves. Existing custom protections are not certified by this check.</p>
  </section>
 <template v-if="mode==='managed' && choice!=='off'">
  <div v-if="wizard" class="setup-wizard">
   <h4>1. Inspect and review</h4>
   <p>Companion files handle faults on the controller. Installation can replace the active event handler. Review external spindle stop, fault lighting and Z support before proceeding. This candidate has no new hardware acceptance.</p>
   <details><summary>Policy file location</summary><p>The parent directory must already exist.</p><label>Policy macro<input v-model.trim="policyPath" :disabled="busy" @change="changed" spellcheck="false"></label></details>
   <button type="button" :disabled="busy" @click="inspect">Inspect proposed changes</button>
   <template v-if="plan">
    <p v-if="!plan.files.length">No file changes required.</p>
    <details v-for="file in plan.files" :key="file.path"><summary>{{file.before===null?'Create':'Back up and update'}} {{file.path}}</summary><p>Proposed contents:</p><pre>{{file.after}}</pre></details>
    <label v-if="plan.replacesCustom"><input v-model="replaceConfirmed" type="checkbox" :disabled="busy">Replace the existing custom handler. I reviewed its machine-specific functions; a backup does not preserve them in the new handler.</label>
    <label><input v-model="installConfirmed" type="checkbox" :disabled="busy">I reviewed the files and machine prerequisites. The machine is stationary, the spindle is independently stopped and axes are secured. Installing connects the new response to future driver faults immediately. Back up existing changed files first.</label>
    <button type="button" :disabled="busy||!plan.files.length||!installConfirmed||(plan.replacesCustom&&!replaceConfirmed)" @click="install">Back up, install &amp; connect handler</button>
   </template>
   <details><summary>Optional MOSFET fault light</summary><p>Download the separate light setup macro. It changes only the PWM frequency of an already configured local GPIO; never use a heater-owned or remote output. Review the GPIO assignment and test after HALT separately.</p><button type="button" @click="downloadLightSetup">Download lamp setup macro</button></details>
   <h4>2. Load and verify the policy</h4>
   <p>Installation sends no G-code. Loading runs only the selected policy macro; no M112, M999, reset or movement is requested. Do not reboot after a partial installation.</p>
   <label><input v-model="activateConfirmed" type="checkbox" :disabled="busy">I reviewed the installed files and authorize loading this policy on the IDLE controller.</label>
   <button type="button" :disabled="busy||!activateConfirmed" @click="activate">Load policy &amp; check</button>
  </div>
 </template>
 <template v-if="mode==='custom'">
  <p><strong>MANAGED EXTERNALLY</strong> — MillDeck does not change this macro or its protection policy.</p>
  <label>Driver-fault macro<input v-model.trim="customPath" :disabled="busy" @change="changed" placeholder="0:/macros/driver-fault-stop.g" spellcheck="false"></label>
  <button type="button" :disabled="busy" @click="check">Check custom file</button>
  <p>The file must be connected to the RRF driver-error event. Finding a file or reference does not prove it stops the machine. Installation, behavior and physical acceptance remain operator-managed.</p>
 </template>
 </div>
 <p role="status">{{busy?'Checking or applying setup…':message}}</p>

</section></template>
<style scoped>
.emergency-settings{border-bottom:1px solid #3a4043;padding-bottom:26px;margin-bottom:26px;line-height:1.5;color:#edf0f1}h3{margin:0 0 12px}h4,legend{margin:16px 0 8px}fieldset{border:0;padding:0;margin:0 0 18px}.mode-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-height:60px}.mode-row label{font-weight:600;margin:0;flex-wrap:wrap}.badge{font-weight:400;border:1px solid #617176;border-radius:4px;padding:2px 8px}.experimental,.warning{color:#f4cb41}label{display:flex;align-items:center;gap:14px;margin:12px 0;min-height:48px}input[type=checkbox],input[type=radio]{width:26px;height:26px;flex:none;accent-color:#00b8bd}input[role=switch]{appearance:none;width:48px;height:28px;border-radius:16px;background:#596166;position:relative}input[role=switch]:before{content:'';position:absolute;width:22px;height:22px;border-radius:50%;background:#edf0f1;top:3px;left:3px}input[role=switch]:checked{background:#009da5}input[role=switch]:checked:before{left:23px}input:not([type=checkbox]):not([type=radio]){min-height:48px;background:#252a2e;color:#edf0f1;border:1px solid #596166;padding:8px;max-width:100%;min-width:0;font:inherit}button{min-height:48px;padding:8px 16px;margin:4px 8px 4px 0;background:#292e32;color:#edf0f1;border:1px solid #61696d;border-radius:5px;font:inherit;cursor:pointer}button.help{width:48px;border-radius:50%;padding:0;}button:disabled,input:disabled{opacity:.5;cursor:default}p{overflow-wrap:anywhere;margin:8px 0 16px;color:#bbc6cb}.help-text{flex-basis:100%;padding-left:40px}.warning{color:#f4cb41}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;padding:12px;background:#10171c}summary{cursor:pointer;min-height:48px;padding:10px 0}.setup-wizard,.setup-method{padding:16px 0}.setup-method{border-top:1px solid #3a4043;margin-top:16px}button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid #00cbd5;outline-offset:3px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}@media(max-width:650px){label{flex-wrap:wrap}.mode-row label{}input:not([type=checkbox]):not([type=radio]){width:100%}}
</style>
