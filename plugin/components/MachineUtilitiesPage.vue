<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { useMachineStore } from '@/stores/machine';
import { useUiStore } from '@/stores/ui';
import { useCncSettings } from '../composables/useCncSettings';
import { useCncMachineState } from '../composables/useCncMachineState';
import { commandFeedback, submitConfiguredAction, submitCncCode } from '../infrastructure/dwc/commandAdapter';
import { evaluateActionAvailability } from '../domain/actionPolicy';
import { guardedMotionAvailability, guardedMotionPolicy } from '../domain/guardedMotion';
import type { ConfiguredAction } from '../domain/machineProfile';
import { telemetryNumber } from '../domain/machineUtilities';
import { lightOutputState } from '../domain/lighting';
import { LAB_MODE } from '../lab/labState';
import { refreshTemperatureStates } from '../infrastructure/dwc/temperatureAdapter';
import { recordDiagnostic } from '../composables/browserDiagnosticBuffer';
import ConnectionLog from './ConnectionLog.vue';
import DriverRecovery from './DriverRecovery.vue';
const recoveryOpen=ref(false);
const machine = useMachineStore(), ui = useUiStore(), state = useCncMachineState();
const { profile } = useCncSettings();
const settings = computed(() => profile.value.machineUtilities);
let temperatureRequest: AbortController | undefined;
let temperatureRetry: ReturnType<typeof setTimeout> | undefined;
function stopTemperatureRefresh(){temperatureRequest?.abort();clearTimeout(temperatureRetry);}
watch(()=>[machine.connector,state.connected.value,machine.isConnecting,machine.isReconnecting,machine.isDisconnecting,settings.value.temperatures.filter(t=>t.source==='analog').map(t=>t.index+':'+String(machine.model.sensors.analog[t.index]?.name??'')).join(',')],()=>{
 stopTemperatureRefresh();
 if(LAB_MODE||!state.connected.value||machine.isConnecting||machine.isReconnecting||machine.isDisconnecting)return;
 const controller=new AbortController();temperatureRequest=controller;
 const indices=settings.value.temperatures.filter(t=>t.source==='analog').map(t=>t.index);
 async function run(attempt:number){
  try{const retry=await refreshTemperatureStates(indices,controller.signal);if(retry&&!controller.signal.aborted&&attempt<2)temperatureRetry=setTimeout(()=>void run(attempt+1),1000);}
  catch(error){if(!controller.signal.aborted)recordDiagnostic('telemetry','Temperature state refresh unavailable: '+String(error));}
 }
 void run(0);
},{immediate:true});
onBeforeUnmount(stopTemperatureRefresh);
const eventDialog = ref<HTMLDialogElement | null>(null);
const eventsExpanded = ref(false);
function expandEvents() {
 eventDialog.value?.showModal();
 eventsExpanded.value = true;
}
const details = ref(false), busy = ref(false), notice = ref('');
const lightRequested = ref<'on'|'off'|'unknown'>('unknown');
const selectedLevel = ref<number|null>(null);
const levels = computed(() => settings.value.brightnessLevels);
// Explicit fictional Lab model; never used as a fallback for production telemetry.
const fixture = { boards:[{mcuTemp:{current:38.5,min:18.5,max:39.5},vIn:{current:24.4,min:23.9,max:24.9},v12:{current:12,min:11.8,max:12.2},freeRam:119088}],fans:[{rpm:1890},{rpm:1350},{rpm:2490}],sensors:{analog:[{name:'MCU',lastReading:38.5,state:'ok'},{name:'PSU',lastReading:30.7,state:'ok'}]},sbc:{model:'Simulated Raspberry Pi',cpu:{avgLoad:4.9,temperature:52},memory:{total:4241620992,available:2541207552},uptime:125400},network:{interfaces:[{actualIP:"192.0.2.10"}]},volumes:[{mounted:true,name:"Lab storage",capacity:128*1073741824,freeSpace:92*1073741824}] };
const model = computed<any>(() => !state.connected.value ? {} : LAB_MODE ? fixture : machine.model);
const number = (v: unknown, digits=1) => { const n=telemetryNumber(v); return n===null ? 'Unavailable' : n.toFixed(digits); };
const bytes = (v:unknown, unit='GiB') => { const n=telemetryNumber(typeof v==='bigint'?Number(v):v); return n===null || n<0 ? 'Unavailable' : `${(n/(unit==='KiB'?1024:1073741824)).toFixed(unit==='KiB'?0:2)} ${unit}`; };
const sbc = computed(() => model.value.sbc);
const sbcIp = computed(() => [...new Set<string>((model.value.network?.interfaces ?? [])
 .map((item: {actualIP?: string} | null) => item?.actualIP)
 .filter((ip: unknown) => typeof ip === 'string' && ip !== '0.0.0.0' && !ip.startsWith('127.') && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split('.').every(part=>Number(part)<=255)))].join(' · '));
const volume = computed(() => model.value.volumes?.[settings.value.storageVolume]);
const diskUsed = computed(() => {
 if (volume.value?.mounted !== true) return null;
 const asBytes = (v: unknown) => telemetryNumber(typeof v==='bigint' ? Number(v) : v);
 const total=asBytes(volume.value.capacity), free=asBytes(volume.value.freeSpace);
 return total!==null && total>0 && free!==null && free>=0 && free<=total ? 100*(total-free)/total : null;
});
const cpu = computed(() => {const n=telemetryNumber(sbc.value?.cpu?.avgLoad);return n!==null && n>=0 && n<=100 ? n : null;});
const memoryUsed = computed(() => { const total=telemetryNumber(sbc.value?.memory?.total), available=telemetryNumber(sbc.value?.memory?.available);return total!==null && total>0 && available!==null && available>=0 && available<=total ? 100*(total-available)/total : null; });
const uptime = computed(() => {const n=telemetryNumber(sbc.value?.uptime);return n===null || n<0 ? 'Unavailable' : `${Math.floor(n/86400)}d ${Math.floor(n%86400/3600)}h ${Math.floor(n%3600/60)}m`;});
const fans = computed(() => settings.value.fans.map(f=>{const n=telemetryNumber(model.value.fans?.[f.index]?.rpm);return {...f,rpm:n!==null && n>=0 ? n : null};}));
const temperatures = computed(() => settings.value.temperatures.map(t=>{
 const sensor = t.source==='analog' ? model.value.sensors?.analog?.[t.index] : null;
 const error = sensor && sensor.state!=='ok' ? String(sensor.state ?? 'Unavailable') : null;
 const value = error ? null : t.source==='analog' ? sensor?.lastReading : t.source==='mcu' ? model.value.boards?.[t.index]?.mcuTemp?.current : sbc.value?.cpu?.temperature;
 return {...t,value:telemetryNumber(value),error};
}));
const lightState = computed(() => !state.connected.value ? 'unknown' : profile.value.lighting.feedbackPort!==null && !LAB_MODE ? lightOutputState(machine.model,profile.value.lighting.feedbackPort,true) : lightRequested.value);
const target = computed(() => lightState.value==='on' ? 'off' : 'on');
const lightAction = computed(() => profile.value.lighting[target.value]);
const lightAllowed = computed(() => settings.value.showLight && profile.value.lighting.enabled && evaluateActionAvailability(lightAction.value.enabled,lightAction.value.policy,state.availabilitySnapshot.value).available);
function macro(path:string):ConfiguredAction { return {enabled:!!path,mode:'macro',value:path,confirm:true,policy:{allowedStatuses:['idle'],requiredHomedAxes:[],requiresJob:false}}; }
const parkAction = computed(() => macro(settings.value.parkMacro));
const parkAvailability = computed(() => guardedMotionAvailability('park',parkAction.value,state.availabilitySnapshot.value,state.spindle.value));
const powerAllowed = computed(() => settings.value.showSbc && settings.value.enablePiPower && state.connected.value && state.machineStatus.value.toLowerCase()==='idle' && (LAB_MODE || (!ui.uiFrozen && machine.isDuetPiManagementPluginRunning)));
const pending = ref<{kind:'park'|'reboot'|'shutdown';context:string}|null>(null);
const context = computed(() => JSON.stringify({profile:profile.value,connected:state.connected.value,status:state.machineStatus.value,homed:state.availabilitySnapshot.value.homedAxes,spindle:state.spindle.value,faults:state.driverFaults.value}));
watch(context,()=>{pending.value=null;selectedLevel.value=null;lightRequested.value='unknown';},{flush:'sync'});
function levelAllowed(i:number) {const a=macro(settings.value.brightnessMacros[i]);return settings.value.showLight && evaluateActionAvailability(a.enabled,a.policy,state.availabilitySnapshot.value).available;}
function request(kind:'park'|'reboot'|'shutdown') {if(busy.value)return;pending.value={kind,context:context.value};}
async function setBrightness(index:number) {
 if(busy.value || !Number.isInteger(index) || !levelAllowed(index)) return;
 const token=context.value; busy.value=true;
 try {
  if(await submitConfiguredAction({...macro(settings.value.brightnessMacros[index]),confirm:false},`Work light ${levels.value[index]}%`)) {
   if(token===context.value) { selectedLevel.value=index; lightRequested.value=index===0?'off':'on'; }
  }
 } finally { busy.value=false; }
}
async function toggleLight() {if(busy.value || !lightAllowed.value)return;busy.value=true;const next=target.value, token=context.value;try{if(await submitConfiguredAction(lightAction.value,`Work light ${next}`)){if(token===context.value)lightRequested.value=next;}}finally{busy.value=false;}}
async function confirm() {
 const p=pending.value;pending.value=null;if(!p || p.context!==context.value || busy.value)return;busy.value=true;
 try {
  if(p.kind==='park' && settings.value.showPark && parkAvailability.value.available) {if(await submitConfiguredAction({...parkAction.value,policy:guardedMotionPolicy('park',parkAction.value.policy)},'Park gantry'))notice.value='Parking command submitted; verify machine completion.';}
  else if((p.kind==='reboot'||p.kind==='shutdown') && powerAllowed.value) {await submitCncCode(p.kind==='reboot'?'M999 B-1':'M999 B-1 P"OFF"',`Pi ${p.kind}`,{allowedStatuses:['idle'],requiredHomedAxes:[],requiresJob:false});notice.value='Pi power request submitted.';}
 } finally {busy.value=false;}
}
const confirmText=computed(()=>pending.value?.kind==='park' ? 'The gantry will move to its configured parking position. The macro may home X, Y, and Z before parking. Make sure the table is clear of workpieces, clamps, and other obstacles. Verify safe tool clearance before continuing.' : `Confirm Raspberry Pi ${pending.value?.kind}. The DWC connection will be lost.`);
</script>
<template>
 <div class="machine-utilities-page">
  <div v-if="LAB_MODE" class="provenance">LAB · SIMULATED TELEMETRY AND COMMANDS</div>
  <button type="button" @click="recoveryOpen=true">DRIVER RECOVERY</button>
  <DriverRecovery v-if="recoveryOpen" @close="recoveryOpen=false" />
  <div class="machine-grid">
   <section class="utility-card utilities"><h2>MACHINE UTILITIES</h2>
    <p v-if="!settings.showLight && !settings.showPark" class="empty">No utilities enabled<br><small>Enable equipment in CNC Settings → Machine Utilities.</small></p>
    <template v-else>
     <div v-if="settings.showLight" class="light-row"><div><v-icon size="42">mdi-lightbulb-outline</v-icon><strong>WORK LIGHT</strong><button :disabled="busy || !lightAllowed" :aria-pressed="lightState==='unknown'?'mixed':lightState==='on'" @click="toggleLight">{{ lightState.toUpperCase() }}</button><small>ON/OFF bindings: Coolant &amp; Lighting</small></div>
      <div class="brightness"><label for="utility-brightness">BRIGHTNESS <b>{{ selectedLevel===null ? '—' : `${levels[selectedLevel]}%` }}</b></label><div class="brightness-track"><input id="utility-brightness" type="range" min="0" max="3" step="1" :value="selectedLevel ?? 0" :disabled="busy || !levels.some((_,i)=>levelAllowed(i))" :aria-valuetext="selectedLevel===null?'Brightness unknown':`${levels[selectedLevel]} percent requested`" @change="setBrightness(Number(($event.target as HTMLInputElement).value))"><div class="brightness-ticks" aria-hidden="true"><span v-for="level in levels" :key="level"></span></div></div><div class="detents"><button v-for="(level,i) in levels" :key="level" :disabled="busy || !levelAllowed(i)" :class="{selected:selectedLevel===i}" @click="setBrightness(i)">{{ level===0?'OFF':`${level}%` }}</button></div><small>Configured macro levels · requested value</small></div>
     </div>
     <div v-if="settings.showPark" class="park-row"><span>GANTRY PARKING</span><button class="amber" :disabled="busy || !parkAvailability.available" :title="parkAvailability.reason ?? undefined" @click="request('park')">PARK GANTRY</button><small>{{ parkAvailability.reason ?? 'Operator confirmation required' }}</small></div>
    </template>
   </section>
   <section class="utility-card cooling"><h2>COOLING &amp; TEMPERATURES</h2>
    <div class="sensor-grid"><div v-for="(t,i) in temperatures" :key="i" class="sensor-tile" :class="{fault:t.error}"><v-icon size="38">mdi-thermometer</v-icon><div><span>{{ t.label }}</span><strong>{{ t.value===null ? (t.error || 'Unavailable') : `${number(t.value)} °C` }}</strong></div></div></div>
    <div class="sensor-grid fans"><div v-for="fan in fans" :key="fan.index" class="sensor-tile"><v-icon size="44" :class="{spinning:fan.rpm!==null && fan.rpm>0}">mdi-fan</v-icon><div><span>{{ fan.label }}</span><strong>{{ fan.rpm===null ? 'Unavailable' : `${number(fan.rpm,0)} RPM` }}</strong><small>{{ fan.rpm===null?'UNKNOWN':fan.rpm>0?'RUNNING':'STOPPED' }}</small></div></div></div>
    <p v-if="!fans.length && !temperatures.length" class="empty">No cooling sensors selected</p>
    <div v-if="settings.showPower" class="power-row"><h3>POWER SUPPLY</h3><div v-for="rail in [{key:'vIn',label:'VIN'},{key:'v12',label:'12V RAIL'}]" :key="rail.key" class="voltage"><span>{{ rail.label }}</span><strong>{{ number(model.boards?.[0]?.[rail.key]?.current) }}<template v-if="telemetryNumber(model.boards?.[0]?.[rail.key]?.current)!==null"> V</template></strong><small v-if="telemetryNumber(model.boards?.[0]?.[rail.key]?.min)!==null || telemetryNumber(model.boards?.[0]?.[rail.key]?.max)!==null">Min {{ number(model.boards?.[0]?.[rail.key]?.min) }} / Max {{ number(model.boards?.[0]?.[rail.key]?.max) }} V</small></div></div>
   </section>
   <section class="utility-card recent"><div class="events-header"><h2>RECENT EVENTS</h2><button type="button" @click="expandEvents">EXPAND</button></div><ConnectionLog v-if="!eventsExpanded" class="utility-log" /></section>
   <section v-if="settings.showSbc" class="utility-card health"><header><h2>SYSTEM HEALTH</h2><button :aria-expanded="details" @click="details=!details">{{ details?'CLOSE':'DETAILS' }}</button></header>
    <div class="metric"><span>CPU LOAD</span><strong>{{ cpu===null?'Unavailable':`${number(cpu)}%` }}</strong><progress max="100" :value="cpu ?? undefined" aria-label="SBC CPU load" /></div>
    <div class="metric"><span>SBC RAM</span><div><strong>{{ bytes(sbc?.memory?.available) }}<template v-if="telemetryNumber(sbc?.memory?.available)!==null"> available</template></strong><small>Total {{ bytes(sbc?.memory?.total) }}</small></div><div><progress max="100" :value="memoryUsed ?? undefined" aria-label="SBC memory used" /><small>{{ memoryUsed===null?'Unavailable':`${number(memoryUsed,0)}% used` }}</small></div></div>
    <div class="metric"><span>DISK USAGE</span><div><strong>{{ diskUsed===null ? 'Unavailable' : bytes(volume.freeSpace)+' free' }}</strong><small>{{ volume?.name || volume?.path || `Volume ${settings.storageVolume}` }}<template v-if="diskUsed!==null"> · {{ bytes(volume.capacity) }} total</template></small></div><div v-if="diskUsed!==null"><progress max="100" :value="diskUsed" aria-label="Disk space used" /><small>{{ number(diskUsed,0) }}% used</small></div></div>
    <div class="metric"><span>DUET FREE RAM</span><strong>{{ bytes(model.boards?.[0]?.freeRam,'KiB') }}</strong></div>
    <div class="health-footer"><div><span>SBC UPTIME</span><strong>{{ uptime }}</strong></div><div><span>SBC IP</span><strong>{{ sbcIp || 'Unavailable' }}</strong></div></div>
    <div v-if="details" class="details"><p>{{ sbc?.model || 'SBC model unavailable' }}</p><p>SBC CPU temperature: {{ number(sbc?.cpu?.temperature) }} °C</p><p>Telemetry uses the existing DWC Object Model connection. Unavailable values are not zero readings.</p><p v-for="(volume,i) in model.volumes ?? []" :key="i">{{ volume?.name || `Volume ${i}` }} · {{ volume?.mounted ? `${bytes(volume.freeSpace)} free / ${bytes(volume.capacity)} total` : 'Not mounted' }}</p></div>
   </section>
  </div>
  <section v-if="settings.showSbc" class="utility-card pi-power"><h2>PI POWER</h2><small>Idle only · DuetPi Management Plugin required · confirmation required</small><button class="amber" :disabled="busy || !powerAllowed" @click="request('reboot')">REBOOT PI</button><button class="danger" :disabled="busy || !powerAllowed" @click="request('shutdown')">SHUTDOWN PI</button></section>
  <dialog ref="eventDialog" class="events-dialog" aria-labelledby="expanded-events-title" @close="eventsExpanded=false">
   <div class="events-header"><h2 id="expanded-events-title">RECENT EVENTS</h2><button type="button" autofocus @click="eventDialog?.close()">CLOSE</button></div>
   <ConnectionLog v-if="eventsExpanded" in-dialog class="expanded-log" />
  </dialog>
  <p v-if="commandFeedback?.failed" role="alert" class="utility-error">{{ commandFeedback.message }}</p>
  <p v-else-if="notice" role="status">{{ notice }}</p>
  <v-dialog :model-value="!!pending" max-width="580" @update:model-value="v=>{if(!v)pending=null}"><v-card :title="pending?.kind==='park' ? 'Park gantry?' : 'Confirm Pi power action'"><v-card-text>{{ confirmText }}</v-card-text><v-card-actions><v-btn @click="pending=null">Cancel</v-btn><v-btn color="warning" @click="confirm">{{ pending?.kind==='park' ? 'Park Gantry' : 'Confirm' }}</v-btn></v-card-actions></v-card></v-dialog>
 </div>
</template>
<style scoped>
.events-header{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;border-bottom:1px solid #485459;padding-bottom:10px;margin-bottom:12px}
.events-header h2{margin:0}
.events-dialog{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:16px;background:#080d10;color:#e5edf1}
.events-dialog[open]{display:flex;flex-direction:column}
.expanded-log{flex:1;min-height:0}

.utility-error{color:#ff7182}.machine-utilities-page{padding:8px 0;color:#e5edf1;font-family:ui-monospace,Consolas,monospace;min-height:0;overflow:auto}.machine-grid{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:12px}.utility-card{background:#080d10;border:2px solid #536064;border-radius:9px;padding:16px;min-width:0}h2{font-size:18px;color:#ffab00;margin:0 0 16px;font-weight:700}h3{font-size:15px;color:#ffab00}.utility-card>h2,.health>header{border-bottom:1px solid #485459;padding-bottom:12px}button{border:1px solid #3b9299;border-radius:5px;background:#152127;color:#e5edf1;font:700 14px ui-monospace,Consolas,monospace;min-height:44px;padding:9px 18px;cursor:pointer}button:disabled{opacity:.4;cursor:default}button:focus-visible,input:focus-visible{outline:2px solid #00dae0;outline-offset:3px}.amber{border-color:#ffab00;color:#ffbf43}.danger{border-color:#ed223f;color:#ff7182}.light-row{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:center;min-height:160px}.light-row>div:first-child{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.light-row small{display:block;width:100%;color:#a5b5bc;font-size:12px}.brightness{border-left:1px solid #465258;padding-left:20px}.brightness label{display:flex;justify-content:space-between}.brightness b{color:#ffab00;font-size:26px}.brightness-track{position:relative;margin:16px 0 4px;padding-bottom:9px}.brightness input{display:block;position:relative;z-index:1;width:100%;accent-color:#00cbd1;margin:0}.brightness-ticks{position:absolute;left:8px;right:8px;top:50%;display:flex;justify-content:space-between;pointer-events:none}.brightness-ticks span{display:block;width:2px;height:11px;background:#a5b5bc}.brightness-track:has(input:disabled) .brightness-ticks{opacity:.4}.detents{display:flex;justify-content:space-between;gap:3px}.detents button{padding:4px;min-height:35px;background:transparent;border-color:transparent;font-size:12px}.detents .selected{border-color:#00cbd1}.park-row{border-top:1px solid #485459;margin-top:20px;padding-top:22px;display:flex;align-items:center;flex-wrap:wrap;gap:16px}.park-row small{font-size:12px;color:#a7b5bd}.sensor-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.sensor-tile{display:flex;align-items:center;gap:12px;border:1px solid #536064;border-radius:7px;padding:12px;min-width:0}.sensor-tile .v-icon{color:#00cbd1;flex-shrink:0}.sensor-tile span,.sensor-tile small{display:block;color:#b6c3ca;font-size:13px}.sensor-tile strong{display:block;font-size:22px;overflow-wrap:anywhere}.sensor-tile small{font-size:11px;color:#00cbd1;margin-top:5px}.sensor-tile.fault strong{color:#ff7182}.fans{margin-top:10px}.spinning{animation:fan-spin 2s linear infinite}@keyframes fan-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.spinning{animation:none}}.power-row{display:grid;grid-template-columns:auto 1fr 1fr;align-items:center;gap:14px;border-top:1px solid #485459;margin-top:16px;padding-top:12px}.voltage{border:1px solid #536064;border-radius:6px;text-align:center;padding:8px}.voltage span,.voltage small{display:block;font-size:12px}.voltage strong{font-size:24px}.voltage small{color:#a5b5bc}.recent{display:flex;flex-direction:column;min-height:240px}.recent,.health{padding-block:12px}.recent .events-header{padding-bottom:8px;margin-bottom:8px}.utility-log{flex:1;min-height:150px;max-height:200px}.health header{display:flex;justify-content:space-between;gap:10px;align-items:center;padding-bottom:8px}.health header h2{margin:0}.metric{display:grid;grid-template-columns:100px minmax(140px,1fr) minmax(90px,1fr);gap:15px;align-items:center;padding:5px 0;border-bottom:1px solid #485459;line-height:1.35}.metric strong{font-size:19px}.metric small{display:block;font-size:12px;color:#a5b5bc}progress{width:100%;height:12px;accent-color:#00cbd1}.health-footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;padding-top:8px}.health-footer div{display:flex;align-items:center;gap:16px}.health-footer span{font-size:12px;color:#b6c3ca}.details{margin-top:20px;border-top:1px solid #485459;padding-top:14px;font-size:13px;color:#b6c3ca}.pi-power{display:flex;align-items:center;flex-wrap:wrap;gap:18px;margin-top:12px}.pi-power h2{margin:0}.pi-power small{flex:1;color:#a5b5bc}.empty{padding:24px 0;color:#a5b5bc}.empty small{font-size:13px}.provenance{color:#ffbf43;text-align:right;font-size:12px;margin-bottom:8px}@media(min-width:1101px){.health .metric{grid-template-columns:120px minmax(140px,1fr) minmax(90px,1fr)}}@media(max-width:1100px){.machine-grid{grid-template-columns:1fr}.utilities{order:0}.cooling{order:1}.health{order:2}.recent{order:3}}@media(max-width:600px){.light-row{grid-template-columns:1fr}.brightness{border:0;padding:0}.power-row{grid-template-columns:1fr 1fr}.power-row h3{grid-column:1/-1}.metric{grid-template-columns:1fr 1fr}.metric>span{grid-column:1/-1}.sensor-grid{grid-template-columns:1fr}.health header{flex-wrap:wrap}}
</style>
