<script setup lang="ts">
import { ref } from 'vue';
import type { ConfiguredAction } from '../domain/machineProfile';
import SettingsPolicy from './SettingsPolicy.vue';
const props = defineProps<{ action: ConfiguredAction; label: string; mandatory?: boolean; help?: string }>();
const advanced = ref(false);
</script>
<template>
 <div class="action-item">
  <div class="action-row">
   <div class="action-name">{{ label }}<small v-if="mandatory">Confirmation mandatory</small></div>
   <label class="enable"><input v-model="action.enabled" type="checkbox" role="switch" :aria-label="`${label}: enabled`"><span class="mobile-label">Enabled</span></label>
   <label class="field"><span class="mobile-label">Type</span><select v-model="action.mode" :aria-label="`${label}: action type`"><option value="macro">Macro file</option><option value="gcode">G-code</option></select></label>
   <label class="field"><span class="mobile-label">Macro path / G-code</span><input v-model="action.value" type="text" spellcheck="false" :placeholder="action.mode === 'macro' ? '0:/macros/example.g' : 'G-code'" :aria-label="`${label}: ${action.mode === 'macro' ? 'macro path' : 'G-code'}`"></label>
   <button class="advanced" type="button" :aria-expanded="advanced" :aria-label="`${label}: advanced settings`" @click="advanced = !advanced"><v-icon size="18">mdi-cog-outline</v-icon> Advanced</button>
  </div>
  <div v-if="advanced" class="expanded"><p v-if="help">{{ help }}</p><SettingsPolicy :policy="action.policy" :name="label" v-model:confirm="action.confirm" :mandatory="mandatory" confirmation-editable /></div>
 </div>
</template>
<style scoped>
.action-item{border-bottom:1px solid #363b3e;}.action-row{display:grid;grid-template-columns:140px 90px 170px minmax(180px,1fr) 140px;gap:16px;align-items:center;min-height:70px;padding:10px 8px;}.action-name{font-weight:500;}.action-name small{display:block;font-size:12px;color:#e9c064;margin-top:5px;}.field{min-width:0;}select,input[type=text]{width:100%;height:46px;padding:0 12px;color:#eee;background:#25292c;border:1px solid #5b6064;border-radius:5px;font:inherit;}input[type=text]{font-family:ui-monospace,Consolas,monospace;font-size:15px;}button{min-height:46px;border:1px solid #5b6064;border-radius:5px;padding:0 12px;color:#eee;background:#25292c;display:flex;align-items:center;justify-content:center;gap:8px;font:inherit;cursor:pointer;}.enable{display:flex;align-items:center;min-height:46px;cursor:pointer;}input[type=checkbox]{width:24px;height:24px;accent-color:#00b8bd;cursor:pointer;}.expanded{padding:8px 8px 20px;}.expanded p{margin:0 0 12px;line-height:1.5;color:#c5cbcd;}.mobile-label{display:none;}input:focus-visible,select:focus-visible,button:focus-visible{outline:2px solid #00ccd2;outline-offset:3px;}
@media(max-width:1250px){.action-row{grid-template-columns:110px 65px 140px minmax(140px,1fr) 115px;gap:10px;}button{font-size:14px;}}
@media(max-width:950px){.action-row{grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:16px 4px;}.field{grid-column:1/-1;}.advanced{grid-column:1/-1;}.mobile-label{display:block;color:#bdc4c7;font-size:14px;margin-bottom:5px;}.enable .mobile-label{margin:0 0 0 8px;}}
</style>

<style scoped>
input[type=checkbox][role=switch]{appearance:none;display:inline-block;box-sizing:border-box;position:relative;flex:0 0 48px;width:48px;min-width:48px;max-width:48px;height:28px;min-height:28px;padding:0;border:0;border-radius:20px;background:#626c72;cursor:pointer;}
input[role=switch]::after{content:'';position:absolute;width:22px;height:22px;border-radius:50%;background:#eee;top:3px;left:3px;}
input[role=switch]:checked{background:#009fa6;}input[role=switch]:checked::after{left:23px;}
</style>

<style scoped>
@container (max-width:760px){.action-row{grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:16px 4px;}.field,.advanced{grid-column:1/-1;}.mobile-label{display:block;color:#bdc4c7;font-size:14px;margin-bottom:5px;}.enable .mobile-label{margin:0 0 0 8px;}}
</style>
