<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useMachineStore } from '@/stores/machine';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { builtInDriverMonitoring, setBuiltInDriverMonitoring, statusDisplayUnits, setStatusDisplayUnits } from '../composables/useStatusDisplay';
import { viewerTable, saveViewerTable } from '../composables/useViewerTable';
import { eventCategories, setEventFilter } from '../composables/useEventFilter';
import { EVENT_CATEGORIES } from '../domain/eventFilter';
import { pluginVersion, dwcVersion } from '../domain/buildInfo';
import { useCncSettings } from '../composables/useCncSettings';
import { cloneProfile, normalizeProfile, DEFAULT_CNC_PROFILE, type CncActionId } from '../domain/machineProfile';
import { activeSharedDriverEvents, sharedEventsSource } from '../composables/useSharedDriverEvents';
import { discoverAxisDrivers, driverId } from '../domain/driverDiscovery';
import { resetDriverCount, resetTargetMatches, resetFeedbackMapping, type DriverResetBinding } from '../domain/driverReset';
import { applyControlsPatch } from '../domain/controlsPatch';
import { assertProfileAdmission } from '../domain/profileAdmission';
import { standardDriverFeedback } from '../domain/driverEvents';
import { LAB_MODE, selectedScenario, labConnected } from '../lab/labState';
import MachineUtilitiesSettings from './MachineUtilitiesSettings.vue';
import SettingsActionRow from './SettingsActionRow.vue';
import SettingsPolicy from './SettingsPolicy.vue';

const { profile, profileError, saveProfile } = useCncSettings();
const draft = ref(cloneProfile(profile.value));
const baseline = ref(JSON.stringify(draft.value));
const sharedDriverEvents = computed(() => activeSharedDriverEvents());
const strictDriverInterlock = computed(() =>
 (LAB_MODE ? selectedScenario.value.driverFaultFixture?.settings : undefined) ?? profile.value.driverFaults,
);
const feedbackPreferenceAvailable = computed(() =>
 !profileError.value && !strictDriverInterlock.value.enabled && !sharedDriverEvents.value && !profile.value.driverEvents.axes.length,
);
const feedbackMode = computed(() => {
 if (profileError.value) return null;
 if (strictDriverInterlock.value.enabled) return 'safety';
 if (!feedbackPreferenceAvailable.value) return null;
 return builtInDriverMonitoring.value ? 'display' : 'none';
});
function selectFeedbackMode(display: boolean) {
 if (feedbackPreferenceAvailable.value) setBuiltInDriverMonitoring(display);
}
const resetAxes = ['X', 'Y', 'Z', 'A'] as const;
const machine = useMachineStore();
const discoveryModel = computed(() => LAB_MODE
 ? (labConnected.value ? selectedScenario.value.driverFaultFixture?.model ?? null : null)
 : (machine.isConnected && !machine.isConnecting && !machine.isReconnecting && !machine.isDisconnecting ? machine.model : null));
function detectedDrivers(axis: string) {
 return discoverAxisDrivers(discoveryModel.value, axis);
}
function driverAssignment(axis: string) {
 return detectedDrivers(axis)?.map(driverId).join(', ') ?? 'Unavailable';
}
const availableResetAxes = computed(() =>
 resetAxes.filter(axis => !draft.value.driverReset.axes.some(binding => binding.axis === axis)),
);
function addResetBinding(axis: typeof resetAxes[number]) {
 const detected = detectedDrivers(axis);
 if (!detected || !availableResetAxes.value.includes(axis)) return;
 draft.value.driverReset.axes.push({
  axis, enabled: false, driverIds: detected.map(driverId), macro: '',
  feedback: needsExplicitResetFeedback.value ? standardDriverFeedback(axis, detected.length) : undefined,
 });
}
function removeResetBinding(index: number) {
 draft.value.driverReset.axes.splice(index, 1);
 if (!draft.value.driverReset.axes.length) draft.value.driverReset.enabled = false;
}
const resetEventSettings = computed(() => sharedDriverEvents.value ?? draft.value.driverEvents);
const needsExplicitResetFeedback = computed(() =>
 !sharedDriverEvents.value && !resetEventSettings.value.enabled && !resetEventSettings.value.axes.length,
);
function resetFeedbackLabel(binding: DriverResetBinding): string {
 const mapping = resetFeedbackMapping(binding, resetEventSettings.value, Boolean(sharedDriverEvents.value));
 if (!mapping) return 'Feedback required';
 if (!needsExplicitResetFeedback.value) return 'Driver-event feedback';
 const standard = standardDriverFeedback(binding.axis, resetDriverCount(binding));
 return standard && standard.rehomeGlobal === mapping.rehomeGlobal &&
  standard.stateGlobals.join() === mapping.stateGlobals.join() &&
  standard.faultGlobals.join() === mapping.faultGlobals.join()
  ? 'Standard feedback' : 'Custom feedback';
}
function useStandardResetFeedback(binding: DriverResetBinding) {
 const mapping = standardDriverFeedback(binding.axis, resetDriverCount(binding));
 if (mapping) binding.feedback = mapping;
}
function updateResetFeedback(
 binding: DriverResetBinding,
 key: 'stateGlobals' | 'faultGlobals' | 'rehomeGlobal',
 event: Event,
 index = 0,
) {
 const value = (event.target as HTMLInputElement).value.trim();
 const feedback = binding.feedback ?? {
  axis: binding.axis,
  stateGlobals: Array.from({ length: resetDriverCount(binding) }, () => ''),
  faultGlobals: Array.from({ length: resetDriverCount(binding) }, () => ''),
  rehomeGlobal: '',
 };
 if (key === 'rehomeGlobal') feedback.rehomeGlobal = value;
 else feedback[key][index] = value;
 if (feedback.rehomeGlobal || feedback.stateGlobals.some(Boolean) || feedback.faultGlobals.some(Boolean)) {
  binding.feedback = feedback;
 } else {
  delete binding.feedback;
 }
}
function resetAssignmentIssue(binding: DriverResetBinding): string {
 const model = discoveryModel.value;
 const detected = detectedDrivers(binding.axis);
 if (!model || !detected) return 'Controller assignment unavailable. Reset is blocked.';
 if (!resetTargetMatches(model, binding, detected)) {
  const saved = binding.driverIds?.join(', ') ?? ('board index ' + binding.board + ', outputs ' + binding.drivers?.join(', '));
  return 'Saved reset target (' + saved + ') differs from RRF. Review the reset macro and binding.';
 }
 return '';
}
function resetBindingIssue(binding: DriverResetBinding): string {
 const assignmentIssue = resetAssignmentIssue(binding);
 if (assignmentIssue) return assignmentIssue;
 const shared = sharedDriverEvents.value;
 const events = resetEventSettings.value;
 try {
  assertProfileAdmission({ driverReset: { enabled: true, axes: [binding] } });
 } catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith('driverReset.macro:')) return 'Enter the full reset macro path, starting with 0:/macros/ and ending in .g.';
  if (message.startsWith('driverReset.feedback')) return 'Enter a distinct controller variable name in every reset feedback field.';
  return message;
 }
 const mapping = resetFeedbackMapping(binding, events, Boolean(shared));
 if (!mapping || mapping.stateGlobals.length !== resetDriverCount(binding) || mapping.faultGlobals.length !== resetDriverCount(binding)) {
  return shared || events.enabled || events.axes.length
   ? 'The current driver-event configuration does not provide reset feedback for this axis.'
   : 'Set the required controller variables in Advanced feedback.';
 }
 return binding.enabled ? '' : 'Turn on the switch for this axis to use this binding.';
}
const resetBindingIssues = computed(() => draft.value.driverReset.axes.map(resetBindingIssue));
const resetConfigurationMissing = computed(() => !resetBindingIssues.value.includes(''));
const dirty = computed(() => JSON.stringify(draft.value) !== baseline.value);
const changeCount = computed(() => countChanges(JSON.parse(baseline.value), draft.value));
function countChanges(a: any, b: any): number {
 if (JSON.stringify(a) === JSON.stringify(b)) return 0;
 if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return 1;
 return [...new Set([...Object.keys(a), ...Object.keys(b)])].reduce((n,k) => n + countChanges(a[k], b[k]), 0);
}
const tableDraft = ref({ ...viewerTable.value });
const tableDirty = computed(() => JSON.stringify(tableDraft.value) !== JSON.stringify(viewerTable.value));
const error = ref(''); const notice = ref(''); const saving = ref(false); const resetDialog = ref(false);
const section = ref(LAB_MODE ? 'accessories' : 'general');
const sections = [
 {id:'general',label:'General',icon:'mdi-cog'},
 {id:'motion',label:'Motion & Coordinates',icon:'mdi-axis-arrow'},
 {id:'spindle',label:'Spindle & VFD',icon:'mdi-engine'},
 {id:'probing',label:'Probing',icon:'mdi-arrow-collapse-down'},
 {id:'accessories',label:'Coolant & Lighting',icon:'mdi-lightbulb'},
 {id:'utilities',label:'Machine Utilities',icon:'mdi-tools'},
 {id:'drivers',label:'Drivers & Recovery',icon:'mdi-cog-sync'},
 {id:'logs',label:'Logs & Diagnostics',icon:'mdi-text-box-outline'},
 {id:'profiles',label:'Profiles & Backup',icon:'mdi-database-outline'},
];
const heading = computed(() => sections.find(s => s.id === section.value)?.label);
const subtitles: Record<string,string> = {
 general:'Profile identity, visible controls and browser display preferences.',
 motion:'Jog speeds, reference moves and work coordinate bindings.',
 spindle:'Spindle commands, speed presets and VFD feedback in one place.',
 probing:'Probe selection, input indices and reviewed probing macros.',
 utilities:'Installed equipment, telemetry and reviewed utility bindings.',
 accessories:'Configure button bindings. Saving does not run commands.',
 drivers:'Separate reported events, strict interlocks and manual recovery.',
 logs:'Choose visible events and optional command-log persistence.',
 profiles:'Import, review and back up your CNC profile.',
};
const axes = ['X','Y','Z','A'] as const;
const actionGroups: Record<string, Array<{title:string;items:Array<{id:CncActionId;label:string;help?:string}>}>> = {
 motion:[{title:'Homing',items:[{id:'home.xy',label:'Home XY'},{id:'home.x',label:'Home X'},{id:'home.y',label:'Home Y'},{id:'home.z',label:'Home Z'}]},
 {title:'Work zero',items:[{id:'zero.xy',label:'Zero XY'},{id:'zero.x',label:'Zero X'},{id:'zero.y',label:'Zero Y'},{id:'zero.z',label:'Zero Z'},{id:'zero.a',label:'Zero A'}]},
 {title:'Return to work zero',items:[{id:'return.w0',label:'Return W0',help:'Requires a reviewed clearance move followed by active work XY zero. No fallback to machine home; the old G53 G0 Z0 binding is blocked.'}]}],
 spindle:[{title:'Start & stop',items:[{id:'spindle.start',label:'Spindle start'},{id:'spindle.stop',label:'Spindle stop'}]}],
 probing:[{title:'Probe macros',items:[{id:'probe.wired',label:'Wired probe',help:'Use a reviewed macro with bounded travel and correct plate thickness. Direct G30 is blocked. Verify the input changes on contact before running.'},{id:'probe.wireless',label:'Wireless probe',help:'Use a reviewed macro with bounded travel. Verify the probe input and clear Z travel before running.'}]}],
 general:[{title:'Job control',items:[{id:'job.start',label:'Start / resume',help:'Managed prepared-job workflow: the standard M24 binding starts the exact prepared path with M32 and resumes with M24. Custom start commands are blocked for review.'},{id:'job.pause',label:'Pause'},{id:'job.stop',label:'Cancel job',help:'Pause first and wait for PAUSED. Cancellation sends M0.'}]}],
};
const presetsAdvanced = ref<string[]>([]); const speedAdvanced = ref(false); const jogAdvanced = ref(false);
const jogRows = computed(() => [
 {axis:'XY',unit:'mm/min',feed:'xyFeed',min:'xyFeedMin',max:'xyFeedMax',step:'xyFeedStep',base:'xyBaseStep'},
 {axis:'Z',unit:'mm/min',feed:'zFeed',min:'zFeedMin',max:'zFeedMax',step:'zFeedStep',base:'zBaseStep'},
 ...(draft.value.axes.A ? [{axis:'A',unit:'deg/min',feed:'aFeed',min:'aFeedMin',max:'aFeedMax',step:'aFeedStep',base:'aBaseStep'} as const] : []),
] as const);
function togglePreset(id: string) { presetsAdvanced.value = presetsAdvanced.value.includes(id) ? presetsAdvanced.value.filter(i => i !== id) : [...presetsAdvanced.value,id]; }
function loadDraft() { draft.value = cloneProfile(profile.value); baseline.value = JSON.stringify(draft.value); error.value = ''; }
watch(profile, () => { if (!dirty.value) loadDraft(); }, {deep:true});
watch(() => draft.value.driverReset, () => {
 if (error.value.startsWith('driverReset.')) error.value = '';
}, { deep: true });
function confirmLeave() { return !(dirty.value || tableDirty.value) || window.confirm('Leave CNC Settings and discard unsaved changes?'); }
onBeforeRouteLeave(confirmLeave);
onBeforeRouteUpdate((to, from) => to.path === from.path || confirmLeave());
async function save() {
 saving.value = true; error.value = ''; notice.value = '';
 try { const validated = normalizeProfile(draft.value); await saveProfile(validated); loadDraft(); notice.value = 'Profile changes saved. No machine commands were run.'; }
 catch(e) { error.value = e instanceof Error ? e.message : String(e); }
 finally { saving.value = false; }
}
function discard() { loadDraft(); notice.value = 'Profile draft discarded.'; }
function stageDefaults() { draft.value = cloneProfile(DEFAULT_CNC_PROFILE); resetDialog.value = false; notice.value = 'Defaults staged only. Review the sections, then Apply changes to save.'; }
function saveTable() { try { saveViewerTable(tableDraft.value); error.value=''; notice.value='Viewer table saved in this browser.'; } catch(e) { error.value=String(e instanceof Error ? e.message : e); } }
async function importJson(event: Event, patch = false) {
 const input = event.target as HTMLInputElement, file = input.files?.[0]; if (!file) return;
 try { const value = JSON.parse(await file.text()); draft.value = patch ? applyControlsPatch(draft.value,value) : normalizeProfile(value); error.value=''; notice.value='Import staged. Review the values, then Apply changes.'; }
 catch(e) { error.value=String(e instanceof Error ? e.message : e); }
 input.value='';
}
function exportProfile() {
 const url=URL.createObjectURL(new Blob([JSON.stringify(draft.value,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='dwccnc-profile.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function filterEvents(event: Event) { const el=event.target as HTMLInputElement; setEventFilter(el.checked ? [...eventCategories.value,el.value] : eventCategories.value.filter(k=>k!==el.value)); }
</script>

<template>
 <div class="cnc-settings" data-testid="cnc-settings">
  <header class="settings-title"><div><h1>CNC Settings</h1><p>{{ draft.profileName }} <span>· {{ LAB_MODE ? 'Lab preview' : 'Plugin ' + pluginVersion }}</span></p></div><span v-if="LAB_MODE" class="lab-badge">SIMULATED</span></header>
  <div class="settings-layout">
   <nav class="settings-nav" aria-label="CNC settings sections"><button v-for="item in sections" :key="item.id" type="button" :class="{selected:section===item.id}" :aria-current="section===item.id ? 'page' : undefined" @click="section=item.id"><v-icon size="24">{{ item.icon }}</v-icon>{{ item.label }}</button></nav>
   <main class="settings-content" :class="{ 'drivers-settings': section === 'drivers' }">
    <header class="section-title"><div><h2>{{ heading }}</h2><p>{{ subtitles[section] }}</p></div><span class="scope">Profile settings</span></header>
    <MachineUtilitiesSettings v-if="section === 'utilities'" :settings="draft.machineUtilities" />
    <div aria-live="polite"><v-alert v-if="profileError" type="error" variant="tonal" class="mb-4">Saved profile rejected; commands blocked: {{ profileError }}</v-alert><v-alert v-if="error" type="error" variant="tonal" closable @click:close="error=''" class="mb-4">{{ error }}</v-alert><v-alert v-if="notice" type="info" variant="tonal" closable @click:close="notice=''" class="mb-4">{{ notice }}</v-alert></div>

    <template v-if="section==='general'">
     <section class="settings-block"><h3>Profile & controls</h3><div class="form-grid"><label>Profile name<input v-model="draft.profileName" type="text"></label><div><span class="label">Visible axes</span><div class="inline-checks"><label v-for="axis in axes" :key="axis"><input v-model="draft.axes[axis]" type="checkbox">{{ axis }}</label></div></div></div></section>
     <section class="settings-block"><h3>Display units <span class="tag">This browser · saves immediately</span></h3><p>Display only. Controller G20/G21, jog distances and the viewer are unchanged.</p><label class="medium-field">DRO & requested feed<select :value="statusDisplayUnits" @change="setStatusDisplayUnits(($event.target as HTMLSelectElement).value)"><option value="mm">Millimetres (mm, mm/min)</option><option value="in">Inches (in, in/min)</option></select></label></section>
     <section class="settings-block"><h3>Viewer working table <span class="tag">This browser · separate save</span></h3><p>Preview reference relative to the file's working zero. Surface Z=0 is not a measured table height.</p><div class="form-grid four"><label v-for="field in ([{key:'x',label:'X size (mm)'},{key:'y',label:'Y size (mm)'},{key:'minX',label:'Minimum X (mm)'},{key:'minY',label:'Minimum Y (mm)'}] as const)" :key="field.key">{{ field.label }}<input v-model.number="tableDraft[field.key]" type="number" step="any"></label></div><div class="button-line"><button type="button" :disabled="!tableDirty" @click="saveTable">Save viewer table</button><button type="button" :disabled="!tableDirty" @click="tableDraft={...viewerTable}">Discard table changes</button></div></section>
    </template>

    <template v-if="section==='accessories'">
     <section class="settings-block"><header class="block-heading"><div><h3>Spindle water pump</h3><p>Water circulation for the spindle. Configure ON and OFF independently.</p></div></header><div class="action-table-heading"><span>Action</span><span>Enabled</span><span>Type</span><span>Macro path / G-code</span><span>Advanced</span></div><SettingsActionRow :action="draft.actions['coolant.on']" label="Pump ON"/><SettingsActionRow :action="draft.actions['coolant.off']" label="Pump OFF"/></section>
     <section class="settings-block"><header class="block-heading"><div><h3><v-icon color="#f1ca42" size="26">mdi-lightbulb</v-icon> Work light</h3><p>ON/OFF toggle. Brightness can be set by the selected macro.</p></div><label class="switch-label"><input v-model="draft.lighting.enabled" type="checkbox" role="switch" aria-label="Enable work light">Enabled</label></header><div class="action-table-heading"><span>Action</span><span>Enabled</span><span>Type</span><span>Macro path / G-code</span><span>Advanced</span></div><SettingsActionRow :action="draft.lighting.on" label="Light ON"/><SettingsActionRow :action="draft.lighting.off" label="Light OFF"/><div class="feedback-field"><label>Output feedback port<input v-model.number="draft.lighting.feedbackPort" type="number" min="0" max="255" step="1" placeholder="Not configured" @change="draft.lighting.feedbackPort = ($event.target as HTMLInputElement).value === '' ? null : draft.lighting.feedbackPort"></label><p>Optional GPIO PWM state; does not measure light output.</p></div></section>
    </template>

    <section v-if="section==='motion'" class="settings-block"><header class="block-heading"><h3>Jog speeds</h3><label class="switch-label"><input v-model="draft.jog.enabled" type="checkbox" role="switch">Enabled</label></header><div class="numeric-table"><div class="numeric-row table-heading"><span>Axis group</span><span>Feed</span><span>Maximum</span><span>Adjustment step</span></div><div class="numeric-row" v-for="row in jogRows" :key="row.axis"><strong>{{ row.axis }}<small>{{ row.unit }}</small></strong><label><span class="sr-only">{{ row.axis }} feed</span><input v-model.number="draft.jog[row.feed]" :aria-label="`${row.axis} feed`" type="number" min="1" step="any"></label><label><span class="sr-only">{{ row.axis }} maximum</span><input v-model.number="draft.jog[row.max]" :aria-label="`${row.axis} maximum`" type="number" min="1" step="any"></label><label><span class="sr-only">{{ row.axis }} adjustment step</span><input v-model.number="draft.jog[row.step]" :aria-label="`${row.axis} adjustment step`" type="number" min="1" step="any"></label></div></div><button type="button" class="mt-4" :aria-expanded="jogAdvanced" @click="jogAdvanced=!jogAdvanced">Advanced jog settings</button><div v-if="jogAdvanced" class="advanced-area"><label class="switch-label"><input v-model="draft.jog.requireHomedAxis" type="checkbox">Require the jogged axis to be homed</label><div class="inline-checks"><label v-for="s in [...new Set(['idle','processing','paused',...draft.jog.allowedStatuses])]" :key="s"><input v-model="draft.jog.allowedStatuses" type="checkbox" :value="s">{{ s }}</label></div><div class="form-grid"><label v-for="row in jogRows" :key="row.axis">{{ row.axis }} minimum feed<input v-model.number="draft.jog[row.min]" type="number" min="1" step="any"></label></div></div></section>

    <template v-for="group in (actionGroups[section] ?? [])" :key="group.title"><section class="settings-block"><h3>{{ group.title }}</h3><p v-if="group.title==='Work zero'">Standard bindings follow active G54–G59. Custom zero macros require G54 review. Teal marks the accepted setup, not current position.</p><div class="action-table-heading"><span>Action</span><span>Enabled</span><span>Type</span><span>Macro path / G-code</span><span>Advanced</span></div><SettingsActionRow v-for="item in group.items" :key="item.id" :action="draft.actions[item.id]" :label="item.label" :help="item.help" :mandatory="['probe.wired','probe.wireless','return.w0'].includes(item.id)"/></section></template>

    <template v-if="section==='spindle'">
     <section class="settings-block"><h3>Speed presets</h3><p>Preset RPM and command binding are preserved independently. Review both when editing.</p><div class="preset-heading"><span>Enabled</span><span>Label</span><span>RPM</span><span>Type</span><span>Macro path / G-code</span><span>Advanced</span></div><div class="preset-item" v-for="preset in draft.spindlePresets" :key="preset.id"><div class="preset-row"><label><span class="mobile-only">Enabled</span><input v-model="preset.enabled" type="checkbox" role="switch" :aria-label="`${preset.label} preset enabled`"></label><label><span class="sr-only">Button label</span><input v-model="preset.label" type="text" aria-label="Preset button label"></label><label><span class="sr-only">RPM</span><input v-model.number="preset.rpm" type="number" min="0" step="any" :aria-label="`${preset.label} preset RPM`"></label><select v-model="preset.mode" :aria-label="`${preset.label} preset action type`"><option value="macro">Macro file</option><option value="gcode">G-code</option></select><input v-model="preset.value" type="text" :aria-label="`${preset.label} preset command`" spellcheck="false"><button type="button" :aria-expanded="presetsAdvanced.includes(preset.id)" @click="togglePreset(preset.id)">Advanced</button></div><SettingsPolicy v-if="presetsAdvanced.includes(preset.id)" :policy="preset.policy" :name="preset.label+' preset'"/></div></section>
     <section class="settings-block"><header class="block-heading"><h3>Variable spindle speed</h3><label class="switch-label"><input v-model="draft.spindleOverride.enabled" type="checkbox" role="switch">Enabled</label></header><div class="form-grid"><label>Type<select v-model="draft.spindleOverride.mode"><option value="macro">Macro file</option><option value="gcode">G-code</option></select></label><label>{{ draft.spindleOverride.mode==='macro' ? 'Macro path (receives S)' : 'G-code template ({rpm})' }}<input v-model="draft.spindleOverride.value" type="text"></label></div><div class="form-grid three"><label>Minimum RPM<input v-model.number="draft.spindleOverride.minRpm" type="number" step="any"></label><label>Maximum RPM<input v-model.number="draft.spindleOverride.maxRpm" type="number" step="any"></label><label>Adjustment step (RPM)<input v-model.number="draft.spindleOverride.stepRpm" type="number" step="any" min="1"></label></div><button type="button" class="mt-4" :aria-expanded="speedAdvanced" @click="speedAdvanced=!speedAdvanced">Advanced speed settings</button><SettingsPolicy v-if="speedAdvanced" :policy="draft.spindleOverride.policy" name="Variable spindle speed"/></section>
     <section class="settings-block"><header class="block-heading"><h3>VFD feedback</h3><label class="switch-label"><input v-model="draft.vfdFeedback.enabled" type="checkbox" role="switch">Enabled</label></header><p>Read reported VFD state from controller globals.</p><div class="form-grid"><label v-for="field in ([{key:'connectedGlobal',label:'Connected global'},{key:'runningGlobal',label:'Running global'},{key:'actualRpmGlobal',label:'Actual RPM global'},{key:'targetRpmGlobal',label:'Target RPM global'},{key:'faultGlobal',label:'Fault global'}] as const)" :key="field.key">{{ field.label }}<input v-model="draft.vfdFeedback[field.key]" type="text" spellcheck="false"></label></div></section>
    </template>

    <section v-if="section==='probing'" class="settings-block"><h3>Inputs & selection</h3><p>Before probing, verify contact detection, bounded Z travel and plate thickness in the actual macro. Confirmation cannot verify physical setup.</p><div class="form-grid three"><label>Primary probe<select v-model="draft.probes.primary"><option value="wired">Wired</option><option value="wireless">Wireless</option></select></label><label>Wired input index<input v-model.number="draft.probes.wiredIndex" type="number" min="0" step="1"></label><label>Wireless input index<input v-model.number="draft.probes.wirelessIndex" type="number" min="0" step="1"></label></div></section>

    <template v-if="section==='drivers'">
     <section class="settings-block">
      <fieldset class="feedback-modes" aria-describedby="feedback-mode-status">
       <legend>Driver Feedback Mode</legend>
       <label class="feedback-mode">
        <input type="radio" name="driver-feedback-mode" :checked="feedbackMode === 'none'" :disabled="!feedbackPreferenceAvailable" @change="selectFeedbackMode(false)">
        <span><strong>Not Configured</strong><small>Built-in monitoring is off. Existing safety policies still apply.</small></span>
       </label>
       <label class="feedback-mode">
        <input type="radio" name="driver-feedback-mode" :checked="feedbackMode === 'display'" :disabled="!feedbackPreferenceAvailable" @change="selectFeedbackMode(true)">
        <span><strong>Display Only</strong><small>Built-in X/Y/Z/A status in this browser, without additional motion interlocks.</small></span>
       </label>
       <label class="feedback-mode">
        <input type="radio" name="driver-feedback-mode" :checked="feedbackMode === 'safety'" disabled>
        <span><strong>Safety Integrated</strong><small>Strict feedback checks apply to command admission. Requires a reviewed safety profile.</small></span>
       </label>
      </fieldset>
      <p id="feedback-mode-status" class="feedback-mode-status" role="status">
       <template v-if="profileError">Configuration invalid. Review the profile error before changing driver settings.</template>
       <template v-else-if="strictDriverInterlock.enabled">Strict feedback checks are enabled. This does not confirm fresh or healthy feedback.</template>
       <template v-else-if="sharedDriverEvents || profile.driverEvents.axes.length">{{ sharedDriverEvents ? 'Legacy machine-file' : 'Profile' }} driver-event configuration is in effect. Events are {{ profile.driverEvents.enabled ? 'enabled and can affect command admission' : 'disabled by this configuration' }}. Strict feedback checks are off.</template>
       <template v-else>Display preference saves in this browser. Safety Integrated is not configured.</template>
      </p>
     </section>
     <section class="settings-block">
      <header class="block-heading"><h3>Manual Driver Reset</h3><label class="switch-label"><input v-model="draft.driverReset.enabled" type="checkbox" role="switch" :disabled="!draft.driverReset.enabled && resetConfigurationMissing" :aria-describedby="resetConfigurationMissing ? 'manual-reset-availability' : undefined">Enable Manual Driver Reset</label></header>
      <p>Reset works in Display Only with a configured binding. It briefly releases holding torque. Support Z. For paired Y, reset covers both drives. Home separately.</p>
      <p v-if="resetConfigurationMissing" id="manual-reset-availability">Complete and enable at least one binding.</p>
      <div class="detected-drivers" role="group" aria-label="Detected drivers">
       <div v-for="axis in resetAxes" :key="axis" class="detected-driver">
        <strong>{{ axis }}</strong>
        <span>Detected drivers: {{ driverAssignment(axis) }}</span>
        <button v-if="availableResetAxes.includes(axis)" type="button" :disabled="!detectedDrivers(axis)" @click="addResetBinding(axis)">Configure {{ axis }} reset</button>
        <span v-else>Reset binding configured below</span>
       </div>
      </div>
      <p class="reset-field-help" id="reset-field-help">Use the full path to a verified macro in <code>0:/macros/</code>. Verify the macro controls every listed driver before enabling reset.</p>
      <section v-for="(binding, bindingIndex) in draft.driverReset.axes" :key="binding.axis" class="reset-binding" :aria-label="binding.axis + ' reset binding'">
       <div class="reset-binding-line" aria-describedby="reset-field-help">
        <label class="switch-label reset-axis-label">
         <input v-model="binding.enabled" type="checkbox" role="switch" :aria-label="'Enable ' + binding.axis + ' binding'">
         {{ binding.axis === 'Y' && resetDriverCount(binding) === 2 ? 'Y1 + Y2' : binding.axis }}
        </label>
        <div class="reset-target">Detected drivers <strong>{{ driverAssignment(binding.axis) }}</strong></div>
        <label class="reset-macro">Reset macro
         <input v-model.trim="binding.macro" type="text" spellcheck="false" placeholder="0:/macros/your-reset.g">
        </label>
        <button type="button" :aria-label="'Remove ' + binding.axis + ' binding'" @click="removeResetBinding(bindingIndex)">Remove</button>
       </div>
       <details v-if="needsExplicitResetFeedback || binding.feedback" class="reset-feedback-details">
        <summary>{{ resetFeedbackLabel(binding) }} · Advanced</summary>
        <p class="reset-field-help">Enter existing controller variable names without the global. prefix. State reports OK or FAULT, Fault records the alarm, and Rehome marks the axis for homing.</p>
        <button v-if="needsExplicitResetFeedback && standardDriverFeedback(binding.axis, resetDriverCount(binding))" type="button" @click="useStandardResetFeedback(binding)">Use standard names</button>
        <div class="reset-binding-line reset-feedback-line">
        <label v-for="index in resetDriverCount(binding)" :key="'state-' + index">
         {{ resetDriverCount(binding) > 1 ? binding.axis + index + ' state global' : 'State global' }}
         <input :value="binding.feedback?.stateGlobals[index - 1] ?? ''" @input="updateResetFeedback(binding, 'stateGlobals', $event, index - 1)" type="text" spellcheck="false">
        </label>
        <label v-for="index in resetDriverCount(binding)" :key="'fault-' + index">
         {{ resetDriverCount(binding) > 1 ? binding.axis + index + ' fault global' : 'Fault global' }}
         <input :value="binding.feedback?.faultGlobals[index - 1] ?? ''" @input="updateResetFeedback(binding, 'faultGlobals', $event, index - 1)" type="text" spellcheck="false">
        </label>
        <label>Rehome global<input :value="binding.feedback?.rehomeGlobal ?? ''" @input="updateResetFeedback(binding, 'rehomeGlobal', $event)" type="text" spellcheck="false"></label>
        </div>
       </details>
       <p v-else class="reset-field-help">{{ resetFeedbackLabel(binding) }}</p>
       <p v-if="resetBindingIssues[bindingIndex]" class="reset-field-help">{{ resetBindingIssues[bindingIndex] }}</p>
      </section>
      <p v-if="draft.driverReset.axes.length" class="reset-field-help">Standard feedback needs matching controller macros. Change variable names in Advanced.</p>
     </section>
     <details class="settings-block advanced-driver-settings">
      <summary>Advanced Configuration</summary>
      <div class="advanced-area">
       <section class="settings-block">
        <h3>Reported driver events</h3>
        <p class="source">Source: {{ sharedEventsSource }}</p>
        <label v-if="sharedDriverEvents" class="switch-label"><input type="checkbox" :checked="sharedDriverEvents.enabled" disabled role="switch">Driver events · machine file (read only)</label>
        <label v-else class="switch-label"><input v-model="draft.driverEvents.enabled" type="checkbox" :disabled="!draft.driverEvents.axes.length" role="switch">Show driver event globals</label>
        <p>Reported OK is advisory. It does not confirm physical health, fresh feedback or position.</p>
        <p v-if="!(sharedDriverEvents ?? draft.driverEvents).axes.length">No event mapping. A reviewed profile or controls patch can provide one.</p>
        <div v-for="mapping in (sharedDriverEvents ?? draft.driverEvents).axes" :key="mapping.axis" class="mapping"><strong>{{ mapping.axis }}</strong><span>{{ mapping.stateGlobals.join(', ') }}</span></div>
       </section>
       <section class="settings-block">
        <h3>Strict driver interlock <span class="tag">{{ profileError ? 'INVALID PROFILE' : strictDriverInterlock.enabled ? 'ENABLED' : 'DISABLED' }}</span></h3>
        <p>Driver, latch, rehome and producer-validity mappings require reviewed profile import. Event display and strict interlocks are separate.</p>
       </section>
      </div>
     </details>
    </template>

    <template v-if="section==='logs'">
     <section class="settings-block"><h3>Visible event categories <span class="tag">This browser · saves immediately</span></h3><p>Display filter only. Diagnostic exports retain the full rolling buffer.</p><div class="inline-checks"><label v-for="category in EVENT_CATEGORIES" :key="category"><input type="checkbox" :value="category" :checked="eventCategories.includes(category)" @change="filterEvents">{{ category }}</label></div></section>
     <section class="settings-block"><header class="block-heading"><h3>Raspberry Pi command log</h3><label class="switch-label"><input v-model="draft.logging.enabled" type="checkbox" role="switch">Persist command log</label></header><p>Requires the companion service. The browser does not write directly to the SBC filesystem.</p><div class="form-grid"><label>Logging endpoint<input v-model="draft.logging.endpoint" type="url" spellcheck="false"></label><label>Timeout (ms)<input v-model.number="draft.logging.timeoutMs" type="number" min="250" max="10000" step="1"></label><label>Log service key (optional)<input v-model="draft.logging.apiKey" type="password" autocomplete="off"></label></div></section>
    </template>

    <template v-if="section==='profiles'">
     <section class="settings-block"><h3>Import & export</h3><p>Imports stage changes only. Review the sections, then Apply changes. Exports include the current draft and may contain a log-service key; keep them private.</p><div class="button-line"><label class="file-button">Import profile JSON<input type="file" accept="application/json,.json" @change="importJson($event)"></label><label class="file-button">Import controls patch<input type="file" accept="application/json,.json" @change="importJson($event,true)"></label><button type="button" @click="exportProfile">Export profile JSON</button></div></section>
     <section class="settings-block"><h3>Restore defaults</h3><p>Stage the default profile for review. Nothing is saved until you Apply changes.</p><button class="warning-button" type="button" @click="resetDialog=true">Stage default profile</button></section>
     <section class="settings-block"><h3>Configuration sources</h3><p>Display preferences and the viewer table are browser-local. The CNC profile uses DWC cache storage. Driver events can be overridden by the shared machine file; command and reset bindings are not shared by that file.</p><p>Plugin {{ pluginVersion }} · DWC {{ dwcVersion }} · Profile schema {{ draft.schemaVersion }}</p></section>
    </template>
   </main>
  </div>
  <footer class="settings-footer"><span role="status">{{ dirty ? `${changeCount} unsaved ${changeCount===1 ? 'change' : 'changes'}` : tableDirty ? 'Profile changes saved' : 'All settings saved' }}<small v-if="tableDirty">Viewer table has separate unsaved changes</small></span><div><button type="button" :disabled="!dirty || saving" @click="discard">Discard</button><button type="button" class="primary-button" :disabled="!dirty || saving" @click="save">{{ saving ? 'Saving…' : 'Apply changes' }}</button></div></footer>
  <v-dialog v-model="resetDialog" max-width="520"><v-card title="Stage default profile?"><v-card-text>This replaces the current draft. Your saved profile stays unchanged until Apply changes.</v-card-text><v-card-actions><v-btn @click="resetDialog=false">Cancel</v-btn><v-btn color="warning" @click="stageDefaults">Stage defaults</v-btn></v-card-actions></v-card></v-dialog>
 </div>
</template>

<style scoped>
.cnc-settings{--teal:#00b8bd;--line:#3a4043;background:#202325;color:#edf0f1;padding:24px 24px 0;font-size:17px;line-height:1.45;min-width:0;}.settings-title{display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:28px;}.settings-title h1{font-size:30px;line-height:1.2;margin:0 0 5px;font-weight:600;}.settings-title p{margin:0;color:#b9c2c7;}.settings-title p span{color:#929da3;}.lab-badge{background:#f4cb41;color:#151515;padding:4px 10px;border-radius:4px;font-size:13px;font-weight:800;}.settings-layout{display:grid;grid-template-columns:255px minmax(0,1fr);gap:28px;}.settings-nav{display:flex;flex-direction:column;align-self:start;position:sticky;top:0;gap:4px;}.settings-nav button{border:0;border-left:4px solid transparent;border-radius:0;background:transparent;justify-content:flex-start;gap:16px;text-align:left;min-height:58px;padding:10px 14px;}.settings-nav button.selected{border-color:#00d3da;background:#123e42;}.settings-nav button.selected .v-icon{color:#f1ca42;}.settings-content{min-width:0;border-left:1px solid var(--line);padding-left:28px;padding-bottom:16px;}.section-title{display:flex;justify-content:space-between;gap:20px;margin-bottom:28px;}.section-title h2{font-size:27px;line-height:1.3;margin:0 0 7px;}.section-title p{margin:0;color:#bdc7cd;font-size:16px;}.scope{white-space:nowrap;font-size:14px;color:#aeb9bf;}.settings-block{padding:0 0 26px;margin-bottom:26px;border-bottom:1px solid var(--line);}.settings-block:last-child{border-bottom:0;}.settings-block h3{font-size:21px;font-weight:600;margin:0 0 8px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;}.settings-block p{color:#bbc6cb;font-size:16px;margin:0 0 16px;max-width:85ch;}.block-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;margin-bottom:12px;}.block-heading h3{margin-bottom:6px;}.block-heading p{margin-bottom:0;}.switch-label{display:flex;align-items:center;gap:12px;min-height:46px;cursor:pointer;}.switch-label input,.inline-checks input{width:23px;height:23px;accent-color:var(--teal);cursor:pointer;}.action-table-heading{display:grid;grid-template-columns:140px 90px 170px minmax(180px,1fr) 140px;gap:16px;background:#2b3033;padding:9px 8px;color:#c8d0d4;font-size:14px;}.feedback-field{display:flex;align-items:center;gap:22px;margin-top:18px;}.feedback-field label{max-width:290px;}.feedback-field p{margin:0;font-size:14px;}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin:16px 0;}.form-grid.three{grid-template-columns:repeat(3,minmax(0,1fr));}.form-grid.four{grid-template-columns:repeat(4,minmax(0,1fr));}label:not(.switch-label):not(.file-button){min-width:0;}label input:not([type=checkbox]):not([type=file]),label select{display:block;margin-top:7px;}.label{display:block;margin-bottom:7px;color:#c2ccd2;}.inline-checks{display:flex;flex-wrap:wrap;gap:10px 24px;}.inline-checks label{display:flex;align-items:center;gap:10px;min-height:46px;}.medium-field{display:block;max-width:400px;}input:not([type=checkbox]):not([type=file]),select{width:100%;min-width:0;height:46px;border:1px solid #596166;border-radius:5px;color:#edf0f1;background:#252a2e;padding:0 12px;font:inherit;box-sizing:border-box;}input[type=number]{font-variant-numeric:tabular-nums;-moz-appearance:textfield;}input[type=number]::-webkit-inner-spin-button,input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0;}button,.file-button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:8px 16px;border:1px solid #61696d;border-radius:5px;color:#edf0f1;background:#292e32;font:inherit;cursor:pointer;}.file-button input{position:absolute;width:1px;height:1px;opacity:0;}.file-button:focus-within,input:focus-visible,select:focus-visible,button:focus-visible{outline:2px solid #00d3da;outline-offset:3px;}button:disabled,input:disabled{opacity:.5;cursor:default;}.button-line{display:flex;flex-wrap:wrap;gap:12px;margin-top:18px;}.tag{font-weight:400;font-size:12px;border:1px solid #566268;border-radius:4px;padding:3px 7px;color:#c0cbd1;}.numeric-row{display:grid;grid-template-columns:130px repeat(3,minmax(120px,1fr));gap:18px;padding:10px 0;border-bottom:1px solid var(--line);align-items:center;}.numeric-row strong small{display:block;color:#aab8bf;font-size:13px;font-weight:400;}.table-heading{color:#bfcbd0;font-size:14px;border:0;}.preset-row,.preset-heading{display:grid;grid-template-columns:70px 90px 130px 150px minmax(170px,1fr) 120px;gap:12px;align-items:center;padding:12px 0;}.preset-heading{font-size:14px;color:#bfcbd0;}.preset-row label input{margin:0!important;}.preset-row input[type=checkbox]:not([role=switch]){width:24px;height:24px;accent-color:var(--teal);}.preset-item{border-bottom:1px solid var(--line);padding-bottom:8px;}.advanced-area{padding:18px;background:#1b2022;margin-top:14px;}.mapping{display:flex;gap:20px;padding:12px 0;border-bottom:1px solid var(--line);}.reset-row{display:grid;grid-template-columns:150px 180px minmax(180px,1fr);gap:16px;align-items:center;padding:16px 0;border-bottom:1px solid var(--line);}.settings-footer{position:sticky;bottom:0;z-index:5;background:#252b2f;border-top:1px solid #4b565d;display:flex;justify-content:space-between;align-items:center;gap:18px;padding:14px 18px;margin-top:16px;box-shadow:0 -6px 16px #0003;}.settings-footer>div{display:flex;gap:12px;}.settings-footer small{display:block;color:#e9c064;font-size:13px;}.primary-button{background:#008e95;border-color:#00c6ce;min-width:150px;}.warning-button{border-color:#b89543;color:#efd493;}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}.mobile-only{display:none;}
@media(max-width:1500px){.settings-layout{grid-template-columns:220px minmax(0,1fr);gap:20px;}.settings-content{padding-left:20px;}.settings-nav button{font-size:15px;gap:10px;padding-left:8px;}.action-table-heading{grid-template-columns:110px 65px 140px minmax(140px,1fr) 115px;gap:10px;}.preset-row,.preset-heading{grid-template-columns:60px 80px 115px 125px minmax(140px,1fr) 105px;gap:10px;}}
@media(max-width:1500px){.settings-layout{grid-template-columns:1fr;}.settings-nav{position:static;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;}.settings-nav button{min-height:52px;}.settings-content{padding-left:0;border-left:0;}.scope{display:none;}}
@media(max-width:950px){.cnc-settings{padding:16px 12px 0;}.settings-nav{grid-template-columns:repeat(2,minmax(0,1fr));}.section-title{margin-bottom:20px;}.action-table-heading,.preset-heading{display:none;}.form-grid,.form-grid.three,.form-grid.four{grid-template-columns:repeat(2,minmax(0,1fr));}.preset-row{grid-template-columns:repeat(2,minmax(0,1fr));}.preset-row>input,.preset-row>button{grid-column:1/-1;}.numeric-row{grid-template-columns:80px repeat(3,minmax(90px,1fr));gap:10px;}.numeric-table{overflow-x:auto;}.block-heading,.feedback-field{flex-wrap:wrap;}.settings-footer{padding:12px;align-items:flex-start;font-size:14px;}.settings-footer>div{flex-wrap:wrap;gap:8px;}.settings-footer button{font-size:14px;padding:8px 12px;}.reset-row{grid-template-columns:1fr;}.mobile-only{display:block;font-size:13px;color:#bdc7cd;}}
@media(max-width:550px){.form-grid,.form-grid.three,.form-grid.four{grid-template-columns:1fr;}.settings-footer{flex-direction:column;}.settings-footer>div{width:100%;}.settings-footer button{flex:1;}}
.feedback-modes{border:0;padding:0;margin:0;min-width:0;}
.feedback-modes legend,.advanced-driver-settings summary{font-size:21px;font-weight:600;}
.feedback-mode{display:flex;align-items:center;gap:12px;min-height:48px;padding:3px 0;}
.feedback-mode input[type=radio]{flex:none;width:22px;height:22px;margin:0;padding:0;accent-color:var(--teal);}
.feedback-mode input[type=radio]:checked{opacity:1;}
.feedback-mode small{display:block;font-size:16px;color:#bbc6cb;}
.settings-block .feedback-mode-status{margin:10px 0 0;}
.advanced-driver-settings summary{width:fit-content;cursor:pointer;padding:10px 0;}
.advanced-driver-settings summary:focus-visible{outline:2px solid #00d3da;outline-offset:3px;}
</style>

<style scoped>
/* Limit the CNC settings surface to its existing DWC settings tab. */
:global(.v-main:has(.v-window-item--active .cnc-settings) > div:has(> .global-container)){display:none;}
:global(.settings-window .v-window-item--active:has(.cnc-settings)){height:100%;}
.cnc-settings{height:100%;display:flex;flex-direction:column;overflow:hidden;}
.settings-title{flex:none;}.settings-layout{flex:1;min-height:0;overflow:hidden;grid-template-rows:minmax(0,1fr);}
.settings-nav{position:static;max-height:100%;overflow-y:auto;}.settings-content{overflow-y:auto;padding-right:12px;container-type:inline-size;}
.settings-footer{position:static;flex:none;margin-top:0;}.settings-title{margin-bottom:24px;}
input[type=checkbox][role=switch]{appearance:none;display:inline-block;box-sizing:border-box;position:relative;flex:0 0 48px;width:48px;min-width:48px;max-width:48px;height:28px;min-height:28px;padding:0;border:0;border-radius:20px;background:#626c72;cursor:pointer;}
input[role=switch]::after{content:'';position:absolute;width:22px;height:22px;border-radius:50%;background:#eee;top:3px;left:3px;}
input[role=switch]:checked{background:#009fa6;}input[role=switch]:checked::after{left:23px;}
@media(max-width:1500px){.settings-layout{grid-template-rows:auto minmax(0,1fr);}.settings-nav{max-height:200px;}}
@media(max-width:550px){.settings-title h1{font-size:25px;}.settings-nav{max-height:135px;}.settings-footer{gap:8px;}}
.feedback-modes{border:0;padding:0;margin:0;min-width:0;}
.feedback-modes legend,.advanced-driver-settings summary{font-size:21px;font-weight:600;}
.feedback-mode{display:flex;align-items:center;gap:12px;min-height:48px;padding:3px 0;}
.feedback-mode input[type=radio]{flex:none;width:22px;height:22px;margin:0;padding:0;accent-color:var(--teal);}
.feedback-mode input[type=radio]:checked{opacity:1;}
.feedback-mode small{display:block;font-size:16px;color:#bbc6cb;}
.settings-block .feedback-mode-status{margin:10px 0 0;}
.advanced-driver-settings summary{width:fit-content;cursor:pointer;padding:10px 0;}
.advanced-driver-settings summary:focus-visible{outline:2px solid #00d3da;outline-offset:3px;}
</style>

<style scoped>
@container (max-width:760px){.action-table-heading,.preset-heading{display:none;}.preset-row{grid-template-columns:repeat(2,minmax(0,1fr));}.preset-row>input,.preset-row>button{grid-column:1/-1;}.form-grid.four{grid-template-columns:repeat(2,minmax(0,1fr));}}
.feedback-modes{border:0;padding:0;margin:0;min-width:0;}
.feedback-modes legend,.advanced-driver-settings summary{font-size:21px;font-weight:600;}
.feedback-mode{display:flex;align-items:center;gap:12px;min-height:48px;padding:3px 0;}
.feedback-mode input[type=radio]{flex:none;width:22px;height:22px;margin:0;padding:0;accent-color:var(--teal);}
.feedback-mode input[type=radio]:checked{opacity:1;}
.feedback-mode small{display:block;font-size:16px;color:#bbc6cb;}
.settings-block .feedback-mode-status{margin:10px 0 0;}
.advanced-driver-settings summary{width:fit-content;cursor:pointer;padding:10px 0;}
.advanced-driver-settings summary:focus-visible{outline:2px solid #00d3da;outline-offset:3px;}
.reset-axis-buttons,.reset-binding-line{display:flex;flex-wrap:wrap;gap:8px;}
.reset-axis-buttons{margin:8px 0;}
.reset-binding{padding:10px 0;border-top:1px solid var(--line);}
.reset-binding-line{align-items:flex-end;}
.reset-binding-line label{font-size:14px;}
.reset-binding-line label input{margin-top:3px;}
.reset-axis-label{min-width:78px;}
.reset-binding{container-type:inline-size;}
.reset-binding-line:not(.reset-feedback-line){
 display:grid;
 grid-template-columns:116px minmax(110px,auto) minmax(0,1fr) 72px;
}


@container (max-width:720px){
 .reset-binding-line:not(.reset-feedback-line){display:flex;}
}
.detected-drivers{display:grid;gap:4px;margin:8px 0;}
.detected-driver{display:grid;grid-template-columns:2em minmax(0,1fr) minmax(0,auto);align-items:center;gap:8px;min-height:44px;}
.reset-target{font-size:16px;overflow-wrap:anywhere;}
.reset-target strong{display:block;}
.reset-binding-line .reset-macro{flex:1 1 190px;}
.reset-binding-line button{padding-inline:10px;font-size:14px;}
.reset-feedback-line{margin-top:8px;}
.reset-feedback-line label{flex:1 1 105px;}
.settings-block .reset-field-help{margin:8px 0;font-size:16px;}
.drivers-settings .section-title h2{font-size:30px;}
.drivers-settings .settings-block h3,
.drivers-settings .feedback-modes legend,
.drivers-settings .advanced-driver-settings > summary{font-size:24px;}
.drivers-settings .feedback-mode strong,
.drivers-settings .reset-feedback-details > summary{font-size:20px;}
.drivers-settings .section-title p,
.drivers-settings .settings-block p,
.drivers-settings .feedback-mode small{font-size:18px;}
.drivers-settings .reset-binding-line label,
.drivers-settings .reset-binding-line button{font-size:16px;}
</style>
