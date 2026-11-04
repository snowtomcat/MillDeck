<script setup lang="ts">
import { computed, ref, shallowRef, watch, nextTick, onMounted, onUnmounted } from "vue";
import { useCncMachineState } from "../composables/useCncMachineState";
import { useMachineStore } from "@/stores/machine";
import { controllerDocument, loadControllerDocument } from "../composables/controllerJobDocument";
import { openVirtualSource, virtualWindow } from "../domain/virtualSource";
import { chooseMonitorSource } from "../domain/monitorSource";
import { createJobTracker } from "../domain/liveJob";
const state = useCncMachineState();
import { previewDocument, localSourceFile } from "../composables/jobWorkspace";
const machine = useMachineStore();
const follow = ref(true), query = ref(""), simulatedLine = ref(1), error = ref(""), labMode = ref("LIVE");
const list = ref<HTMLElement | null>(null);
const connected = computed(() => machine.isConnected && !machine.isReconnecting && !machine.isConnecting && !machine.isDisconnecting);
const file = computed(() => connected.value ? machine.model.job.file : null);
const fileKey = computed(() => file.value?.fileName ? `${file.value.fileName}\n${file.value.size}\n${file.value.lastModified}` : "");
const document = computed(() => controllerDocument.value?.key === fileKey.value ? controllerDocument.value : null);
const tracker = createJobTracker();
const position = shallowRef<{mode:string;offset:number|null}>({mode:"UNAVAILABLE",offset:null});
watch(() => [connected.value, fileKey.value, machine.model.state.status, machine.model.move.currentMove.filePosition, machine.model.job.filePosition], () => {
  position.value = tracker.update({key:fileKey.value,connected:connected.value,status:String(machine.model.state.status),move:machine.model.move.currentMove.filePosition,read:machine.model.job.filePosition,size:Number(file.value?.size ?? 0)});
}, {immediate:true,flush:"sync"});
let request = 0;
async function load() {
  const token = ++request; error.value = "";
  if (state.labMode || !file.value?.fileName || !fileKey.value) return;
  const currentFile = file.value, key = fileKey.value;
  try { await loadControllerDocument(key,currentFile.fileName!,Number(currentFile.size),async signal => await machine.connector!.download(currentFile.fileName!,"blob",signal) as Blob); }
  catch(e) { if(token === request) error.value = e instanceof Error ? e.message : String(e); }
}
watch(fileKey, () => { scrollTop.value=0;query.value="";void load(); });
onMounted(() => { void load(); });
onUnmounted(() => { request++; });
const text = computed(() => state.labMode ? previewDocument.value?.text ?? "" : document.value?.index.text ?? "");
const localBlob = computed(() => localSourceFile.value ?? (previewDocument.value && previewDocument.value.kind !== "controller" && previewDocument.value.text ? new Blob([previewDocument.value.text]) : null));
const selection = computed(() => chooseMonitorSource(state.labMode,String(machine.model.state.status),!!localBlob.value,!!document.value));
const name = computed(() => selection.value === "local" ? previewDocument.value?.name ?? localSourceFile.value?.name : document.value?.name ?? file.value?.fileName);
const sourceRevision=ref(0);
const virtual = shallowRef<Awaited<ReturnType<typeof openVirtualSource>> | null>(null);
const scrollTop=ref(0), viewportHeight=ref(600), sourceRows=shallowRef<Array<{number:number;text:string;offset:number}>>([]);
const lineCount=computed(()=>virtual.value?.count ?? 0);
const liveLine=ref<number|null>(null);
const sourceBlob=computed(()=>{const blob=selection.value === "local" ? localBlob.value : selection.value === "controller" ? document.value?.blob : null;return blob ? (sourceRevision.value ? blob.slice() : blob) : null;});
async function reloadSource(){ if(selection.value === "local"){sourceRevision.value++;return;}await load(); }
let sourceAbort:AbortController|null=null, rowRequest=0;
watch(sourceBlob,async blob=>{
 sourceAbort?.abort();sourceAbort=new AbortController();const signal=sourceAbort.signal;virtual.value=null;sourceRows.value=[];liveLine.value=null;scrollTop.value=0;query.value="";error.value="";
 if(!blob)return;
 try{const source=await openVirtualSource(blob,signal);if(signal.aborted)return;virtual.value=source;await refreshRows();}
 catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:String(e);}
},{immediate:true});
onUnmounted(()=>{sourceAbort?.abort();rowRequest++;virtual.value=null;sourceRows.value=[];});
watch(()=>[position.value.offset,virtual.value,selection.value],async()=>{const source=virtual.value,offset=position.value.offset;if(!source||offset===null||selection.value!=="controller"){liveLine.value=null;return;}try{const line=await source.lineAt(offset);if(source===virtual.value && offset===position.value.offset && selection.value === "controller")liveLine.value=line;}catch{if(source===virtual.value)liveLine.value=null;}});
const windowRows=computed(()=>virtualWindow(scrollTop.value,viewportHeight.value,lineCount.value));
async function refreshRows(){const ticket=++rowRequest,source=virtual.value;if(!source)return;try{const rows=await source.rows(windowRows.value.first+1,windowRows.value.end-windowRows.value.first);if(ticket===rowRequest && source===virtual.value)sourceRows.value=rows;}catch(e){if(ticket===rowRequest)error.value=String(e);}}
watch(windowRows,()=>{void refreshRows();});
let sourceResize:ResizeObserver|undefined;
onMounted(()=>{if(list.value){sourceResize=new ResizeObserver(()=>{sourceScroll();});sourceResize.observe(list.value);sourceScroll();}});
onUnmounted(()=>sourceResize?.disconnect());
function sourceScroll(){if(list.value){scrollTop.value=list.value.scrollTop;viewportHeight.value=list.value.clientHeight;}}

const current = computed(() => state.labMode ? ["DISCONNECTED","UNAVAILABLE","INACTIVE"].includes(labMode.value) ? null : simulatedLine.value : liveLine.value);
const mode = computed(() => state.labMode ? `LAB / ${labMode.value}` : position.value.mode);
const statusMenu = ref<HTMLDetailsElement | null>(null);
const statusName = computed(() => state.labMode ? labMode.value : position.value.mode);
const statusTone = computed(() => statusName.value === "LIVE" ? "live" : statusName.value === "DISCONNECTED" ? "offline" : /LAST POSITION|READ POSITION/.test(statusName.value) ? "estimated" : "neutral");
const statusHelp = computed(() => {
  const value = statusName.value;
  if(value === "LIVE") return "Latest controller-reported position of the job move being executed.";
  if(value === "LAST POSITION") return "Last known job-move position, retained while the current move position is unavailable. This may occur between moves or during macros.";
  if(value.includes("READ POSITION")) return "File read position only; buffering may put this ahead of physical motion.";
  if(value === "PAUSED") return "The controller has confirmed a pause. The last known job position is retained.";
  if(value === "DISCONNECTED") return "Connection lost or reconnecting. No current position is highlighted.";
  if(value === "INACTIVE") return selection.value === "local" ? "The opened file is available for source inspection. No job is executing, so there is no current execution line." : "No active job execution. The job may be prepared, completed or cancelled.";
  return "The job is active but a usable file position is unavailable.";
});
function dismissStatus(event: Event) { if (!statusMenu.value?.contains(event.target as Node)) statusMenu.value?.removeAttribute("open"); }
function escapeStatus(event: KeyboardEvent) { if(event.key === "Escape" && statusMenu.value?.open) { statusMenu.value.removeAttribute("open"); statusMenu.value.querySelector("summary")?.focus(); } }
onMounted(() => { window.document.addEventListener("pointerdown", dismissStatus); window.document.addEventListener("keydown", escapeStatus); });
onUnmounted(() => { window.document.removeEventListener("pointerdown", dismissStatus); window.document.removeEventListener("keydown", escapeStatus); });
const searchRows=shallowRef<Array<{number:number;text:string;offset:number}>>([]);
let searchTimer:ReturnType<typeof setTimeout>|undefined,searchGeneration=0;
watch(query,value=>{clearTimeout(searchTimer);const token=++searchGeneration;searchRows.value=[];if(!value)return;searchTimer=setTimeout(async()=>{
 const source=virtual.value;if(!source)return;const found:Array<{number:number;text:string;offset:number}>=[];
 try{for(let line=1;line<=source.count && found.length<200;line+=160){if(token!==searchGeneration||source!==virtual.value)return;const rows=await source.rows(line,160);for(const row of rows)if(row.text.toLowerCase().includes(value.toLowerCase())){found.push(row);if(found.length===200)break;}await new Promise<void>(resolve=>setTimeout(resolve,0));}if(token===searchGeneration)searchRows.value=found;}catch(e){if(token===searchGeneration)error.value=String(e);}
 },250);});
onUnmounted(()=>{clearTimeout(searchTimer);searchGeneration++;});
const visible=computed(()=>query.value ? searchRows.value : sourceRows.value);
function time(value:unknown) { if(typeof value!=="number" || !Number.isFinite(value) || value<0) return "—"; const seconds=Math.floor(value);return `${Math.floor(seconds/3600).toString().padStart(2,"0")}:${Math.floor(seconds/60%60).toString().padStart(2,"0")}:${(seconds%60).toString().padStart(2,"0")}`; }
const progress = computed(() => !state.labMode && connected.value && position.value.offset !== null && file.value?.size ? Math.max(0,Math.min(100,100*position.value.offset/Number(file.value.size))) : null);
function tokens(text:string) { return text.split(/(;.*$|\([^)]*\)|\b[GMT]\d+(?:\.\d+)?|\b[XYZABIJKRFS][-+]?\d*(?:\.\d+)?)/g).filter(Boolean).map(text => ({ text, tone: /^[;(]/.test(text) ? 'comment' : /^[GMT]/.test(text) ? 'command' : /^[FS]/.test(text) ? 'feed' : /^[XYZABIJKR]/.test(text) ? 'coordinate' : '' })); }
async function locate() {
 if(current.value===null || !Number.isSafeInteger(current.value) || current.value<1 || current.value>lineCount.value)return;
 await nextTick();if(list.value){list.value.scrollTop=Math.max(0,(current.value-1)*30*Math.min(1,8000000/Math.max(1,lineCount.value*30)));sourceScroll();await nextTick();await refreshRows();await nextTick();
 const target=list.value.querySelector<HTMLElement>('.current');
 if(target){const rowRect=target.getBoundingClientRect(),box=list.value.getBoundingClientRect();if(rowRect.top<box.top || rowRect.bottom>box.bottom){list.value.scrollTop+=rowRect.top-box.top-list.value.clientHeight/2;sourceScroll();}}
 }
}
// Explicit Lab navigation must work even after manual paging disabled Follow.
watch(simulatedLine, value => {
  if (!state.labMode || !Number.isSafeInteger(value) || value < 1 || value > lineCount.value) return;
  query.value = "";
  void locate();
});
watch(current,()=>{if(follow.value && !query.value) void locate();});
watch(follow,value=>{if(value){query.value="";void locate();}});
watch(text,()=>{simulatedLine.value=1;scrollTop.value=0;query.value="";if(follow.value)void locate();});
</script>
<template>
<section class="monitor">
<header>
  <strong>G-CODE MONITOR</strong>
  <span :title="name ?? 'No file loaded'">{{ name ?? 'NO FILE LOADED' }}</span>
  <details ref="statusMenu" class="status-menu">
    <summary class="status-badge" :class="statusTone" :title="statusHelp"><small v-if="state.labMode">LAB / </small>{{ statusName }} <span aria-hidden="true">▾</span></summary>
    <div class="status-popover">
      <strong>{{ mode }}</strong><p>{{ statusHelp }}</p><small>Read-only source monitor</small>
      <template v-if="state.labMode">
        <label>Simulated mode<select v-model="labMode" aria-label="Simulated monitor mode"><option v-for="item in ['LIVE','LAST POSITION','READ POSITION','PAUSED','DISCONNECTED','UNAVAILABLE','INACTIVE']" :key="item">{{ item }}</option></select></label>
        <label>Simulated line<input v-model.number="simulatedLine" type="number" min="1" :max="lineCount" aria-label="Simulated file line"></label>
        <small>Display simulation only. No controller connection is changed.</small>
      </template>
      <button v-else type="button" :disabled="selection === 'none' && !file?.fileName" @click="reloadSource">{{ selection === "local" ? "REINDEX SOURCE" : "RELOAD FILE" }}</button>
      <button type="button" @click="statusMenu?.removeAttribute('open')">CLOSE</button>
    </div>
  </details>
</header>
<div class="toolbar"><input v-model="query" placeholder="Find in file" aria-label="Find in G-code"><label><input v-model="follow" type="checkbox"> FOLLOW</label><button :disabled="current === null" :title="current === null ? 'No execution position is available' : 'Show the current reported line'" @click="query=''; locate()">BACK TO CURRENT</button></div>

<div ref="list" class="source" tabindex="0" aria-label="Read-only G-code source" @scroll.passive="sourceScroll" @wheel.passive="follow=false" @touchstart.passive="follow=false">
 <p v-if="!virtual" class="empty">{{ error || (sourceBlob ? "Indexing source in bounded chunks…" : "Choose a job file to inspect its source.") }}</p>
 <template v-else>
  <p v-if="error" class="empty">{{ error }}</p>
  <div v-if="!query" :style="{height:windowRows.top+'px'}" aria-hidden="true" />
  <div v-for="row in visible" :key="row.number" class="line" :class="{current:row.number===current}"><span class="number">{{ row.number===current ? '>' : '' }} {{ row.number }}</span><code><span v-for="(token,i) in tokens(row.text.slice(0,1024))" :key="i" :class="token.tone">{{ token.text }}</span><span v-if="row.text.length>1024" title="Display truncated at 1024 characters; original file is unchanged"> … [display truncated]</span></code></div>
  <div v-if="!query" :style="{height:windowRows.bottom+'px'}" aria-hidden="true" />
 </template>
</div>
<div class="summary"><strong>JOB SUMMARY  /  {{ state.machineStatus.value }}</strong><span>{{ state.job.value.fileName ?? name ?? "No job" }}</span><progress :value="progress ?? 0" max="100" /><span>{{ progress === null ? "Progress unavailable" : `${Math.round(progress!)}%` }}</span><small>Elapsed {{ time(!state.labMode && connected ? machine.model.job.duration : null) }} / Remaining ~{{ time(!state.labMode && connected ? machine.model.job.timesLeft.file : null) }}</small></div>
<footer><span>LINE {{ virtual ? current ?? "—" : "—" }} / {{ lineCount }}</span><span :title="statusHelp">{{ state.labMode ? "SIMULATED" : selection === "local" ? "LOCAL SOURCE / NO LIVE POSITION" : statusName === "LIVE" ? "CONTROLLER REPORTED" : statusName }}</span></footer>
</section>
</template>
<style scoped>
.pagination{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;font-size:.72rem;border-top:1px solid #55595c}
.summary{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:14px;border-top:1px solid #55595c}.summary strong{color:#ff9a36}.summary progress{accent-color:#00bfc9;flex:1;min-width:100px}.summary span{overflow-wrap:anywhere;max-width:100%}.summary small{color:#88969d}
.monitor{display:flex;flex-direction:column;min-width:0;min-height:0;border:2px solid #55595c;border-radius:10px;background:#020303;overflow:hidden;color:#f5f7f8;font-family:ui-monospace,Consolas,monospace}header,.toolbar,footer{display:flex;align-items:center;gap:14px;padding:12px;border-bottom:1px solid #55595c}header strong{color:#ff9a36}header span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}header small{color:#42cbd0}.toolbar input{min-width:0;flex:1}.toolbar label{display:flex;align-items:center;white-space:nowrap;gap:8px}input,button,select{background:#17191b;color:#fff;border:1px solid #606265;border-radius:6px;padding:10px;font:inherit}button{min-height:44px;border-color:#40888d}.simulation{justify-content:space-between;color:#ffbf57;font-size:.8rem}.simulation input{width:85px}.source{position:relative;flex:1;overflow:auto;overflow-anchor:none;padding:0;min-height:200px}.line{display:flex;height:30px;line-height:30px;white-space:pre;min-width:max-content}.number{width:110px;flex-shrink:0;text-align:right;padding-right:18px;color:#88969d;user-select:none}.current{background:#553000;box-shadow:inset 3px 0 #ff9a36}code{font:inherit}.command{color:#ff9a36}.coordinate{color:#42cbd0}.feed{color:#f4de70}.comment{color:#88969d}.empty{padding:28px;color:#a7b4ba;line-height:1.8}footer{flex-wrap:wrap;color:#ffbf57;font-size:.78rem;border-bottom:0;border-top:1px solid #55595c}footer span{color:#88969d}
</style>

<style scoped>
.monitor > header { padding:6px 12px; min-height:44px; gap:12px; flex-shrink:0; }
header > strong { flex-shrink:0; }
header > span { min-width:0; }
.status-menu { position:relative; flex-shrink:0; }
.status-badge { display:flex; align-items:center; gap:6px; min-height:36px; padding:4px 10px; border:1px solid #58656c; border-radius:5px; cursor:pointer; list-style:none; font-size:.78rem; font-weight:700; white-space:nowrap; }
.status-badge::-webkit-details-marker { display:none; }
.status-badge span { flex:none; }
.status-badge:focus-visible { outline:2px solid #fff; outline-offset:3px; }
.status-badge.live { color:#42cbd0; border-color:#40888d; background:#102629; }
.status-badge.estimated { color:#ffbf57; border-color:#8d704a; background:#2c2112; }
.status-badge.offline { color:#ff8892; border-color:#b6404b; background:#30151a; }
.status-badge.neutral { color:#bac6cc; background:#17191b; }
.status-badge small { color:inherit; font:inherit; }
.status-popover { position:absolute; z-index:60; right:0; top:calc(100% + 8px); display:grid; gap:12px; width:min(340px,calc(100vw - 48px)); padding:16px; border:1px solid #58656c; border-radius:8px; background:#10171c; box-shadow:0 12px 30px #000b; white-space:normal; }
.status-popover p { margin:0; font-size:.85rem; line-height:1.5; color:#c5d0d5; }
.status-popover small { color:#88969d; }
.status-popover label { display:grid; gap:6px; font-size:.8rem; }
.status-popover input,.status-popover select { box-sizing:border-box; min-width:0; width:100%; }
footer { justify-content:space-between; padding:7px 12px; min-height:30px; }
@media(max-width:650px) { .monitor > header { flex-wrap:wrap; } .status-menu { margin-left:auto; } }
</style>
