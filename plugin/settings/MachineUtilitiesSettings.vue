<script setup lang="ts">
import SettingsHelp from './SettingsHelp.vue';
import type { MachineUtilities } from '../domain/machineUtilities';
import { useMachineStore } from '@/stores/machine';
import { LAB_MODE } from '../lab/labState';
defineProps<{ settings: MachineUtilities }>();
const machine = useMachineStore();
</script>
<template>
 <div class="utility-settings">
  <section><h3>Visible sections</h3><p>Select installed equipment. Saving does not execute commands. Missing telemetry is shown as unavailable.</p>
   <div class="checks"><label><input v-model="settings.showPower" type="checkbox">Power supply</label><label><input v-model="settings.showSbc" type="checkbox">Raspberry Pi / SBC health</label><label><input v-model="settings.showLight" type="checkbox">Work light</label><label><input v-model="settings.showPark" type="checkbox">Park gantry</label></div>
  </section>
  <section><h3>Disk usage</h3><p>Choose the Object Model volume index. Usage updates with DWC telemetry.</p><label>Storage volume index<input v-model.number="settings.storageVolume" type="number" min="0" max="255" step="1"></label><p>Detected: {{ LAB_MODE ? '0: Lab storage' : machine.model.volumes.map((v,i)=>v?.mounted ? `${i}: ${v.name || v.path || 'Storage'}` : '').filter(Boolean).join(' · ') || 'None' }}</p></section>
  <section><h3>Fans</h3><p>Use the Object Model fan index, not a GPIO number. <SettingsHelp label="Use the Object Model fan index" text="Use the Object Model fan index, not a GPIO number. Labels can be Intake, Exhaust or any equipment name. No fans selected means no fan tiles." /></p>
   <p>Detected: {{ LAB_MODE ? 'Lab fixture: 0, 1, 2' : machine.model.fans.map((f,i) => f ? `${i}: ${f.name || 'Unnamed'}` : '').filter(Boolean).join(' · ') || 'None' }}</p>
   <div v-for="(fan,i) in settings.fans" :key="i" class="mapping"><label>Fan index<input v-model.number="fan.index" type="number" min="0" max="255"></label><label>Display name<input v-model="fan.label" maxlength="60"></label><button type="button" @click="settings.fans.splice(i,1)">Remove</button></div>
   <button type="button" :disabled="settings.fans.length >= 32" @click="settings.fans.push({index: Array.from({length:256},(_,i)=>i).find(i=>!settings.fans.some(f=>f.index===i)) ?? 0,label:'Fan'})">Add fan</button>
  </section>
  <section><h3>Temperatures</h3><p>Choose only temperature sensors. <SettingsHelp label="Choose only temperature sensors" text="Choose only temperature sensors. Analog indices refer to sensors.analog; MCU indices refer to boards. Avoid adding the same MCU via both sources." /></p>
   <div v-for="(sensor,i) in settings.temperatures" :key="i" class="mapping"><label>Source<select v-model="sensor.source" @change="sensor.source==='pi' && (sensor.index=0)"><option value="analog">Analog temperature</option><option value="mcu">Duet MCU</option><option value="pi">Pi CPU</option></select></label><label v-if="sensor.source!=='pi'">Index<input v-model.number="sensor.index" type="number" min="0" max="255"></label><label>Name<input v-model="sensor.label" maxlength="60"></label><button type="button" @click="settings.temperatures.splice(i,1)">Remove</button></div>
   <button type="button" :disabled="settings.temperatures.length >= 32" @click="settings.temperatures.push({source:'analog',index:0,label:'Temperature'})">Add temperature</button>
  </section>
  <section><h3>Work light brightness</h3><p>ON/OFF uses the existing Coolant &amp; Lighting bindings. <SettingsHelp label="ON/OFF uses the existing Coolant" text="ON/OFF uses the existing Coolant &amp; Lighting bindings. Choose three increasing percentages after OFF (0%). Each position uses its own reviewed macro; its configured macro must produce the percentage shown. Empty paths disable that position; no GPIO is assumed." /></p>
   <div class="mapping" v-for="(level,i) in settings.brightnessLevels" :key="i"><label>Position {{ i+1 }} (%)<input v-model.number="settings.brightnessLevels[i]" type="number" min="0" max="100" step="1" :disabled="i===0"></label><label>{{ level===0 ? 'OFF' : `${level}%` }} macro<input v-model="settings.brightnessMacros[i]" placeholder="/macros/reviewed-light-level.g"></label></div>
  </section>
  <section><h3>Park gantry</h3><p>Requires a reviewed macro, idle machine, clear interlocks, known stopped spindle and operator confirmation. The macro may home X, Y, and Z before parking.</p><label>Reviewed parking macro<input v-model="settings.parkMacro" placeholder="/macros/reviewed-park.g"></label></section>
  <section><h3>Pi power actions</h3><label><input v-model="settings.enablePiPower" type="checkbox">Enable Reboot / Shutdown buttons</label><p>Requires the running DuetPi Management Plugin, idle state and confirmation. Disabled by default.</p></section>
 </div>
</template>
<style scoped>
section{border-bottom:1px solid #3a4043;padding-bottom:22px;margin-bottom:22px}h3{margin-bottom:8px}p{color:#bbc6cb;margin:8px 0 16px}.checks{display:flex;flex-wrap:wrap;gap:20px}.checks label{display:flex;align-items:center;gap:10px}.mapping{display:flex;flex-wrap:wrap;gap:16px;align-items:end;margin:14px 0}.mapping label{flex:1;min-width:100px}input:not([type=checkbox]),select{display:block;width:100%;background:#252a2e;border:1px solid #596166;border-radius:5px;color:#edf0f1;padding:10px;margin-top:6px;min-height:46px;font:inherit}input[type=checkbox]{width:23px;height:23px;accent-color:#00b8bd}button{border:1px solid #61696d;border-radius:5px;background:#292e32;color:#edf0f1;padding:10px 16px;min-height:46px;font:inherit}button:disabled{opacity:.4}input:focus-visible,select:focus-visible,button:focus-visible{outline:2px solid #00d3da;outline-offset:2px}
</style>
