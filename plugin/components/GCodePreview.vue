<script setup lang="ts">

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMachineStore } from "@/stores/machine";
import { LAB_MODE } from "../lab/labState";
import { loadControllerDocument, invalidateControllerDocument } from "../composables/controllerJobDocument";
import { previewDocument, preparedJob, localSourceFile } from "../composables/jobWorkspace";
import { jobPreparation } from "../infrastructure/dwc/jobAdapter";
import { recordDiagnostic } from "../composables/browserDiagnosticBuffer";

import type { Viewer_Proxy } from "@duet3d/gcodeviewer";

import { CNC_VIEWER_DEMO, validateViewerFile, validateViewerText } from "../domain/viewerInput";
import { readViewerFile } from "../domain/viewerFile";

import { viewerTable } from "../composables/useViewerTable";
import { sourcePage } from "../domain/viewerSource";

import { CNC_VIEWER_REFERENCE } from "../domain/viewerReference";



const input = ref<HTMLInputElement | null>(null);
const machine = useMachineStore();
const preparationError = ref("");
const controllerFile = computed(() => !LAB_MODE && machine.isConnected ? machine.model.job.file : null);
const controllerFileKey = computed(() => controllerFile.value?.fileName ? `${controllerFile.value.fileName}\n${controllerFile.value.size}\n${controllerFile.value.lastModified}` : "");

const canvas = ref<HTMLCanvasElement | null>(null);

const viewport = ref<HTMLDivElement | null>(null);

const canvasGeneration = ref(0);

const fileName = ref("");

const status = ref("Open a local G-code file or load the synthetic demo.");

const error = ref("");

const loading = ref(false);

const loaded = ref(false);

const travels = ref(true);

const expanded = ref(false);

const position = ref(100);

const endPosition = ref(0);

const height = ref("");

const colorMode = ref("feed");

const playing = ref(false);

const speed = ref(1);

const source = ref("");

const showSource = ref(false);

const page = ref(0);

const tableVisible = ref(false);
const menu = ref<"file" | "view" | "info" | null>(null);
function toggleMenu(value: "file" | "view" | "info") { menu.value = menu.value === value ? null : value; }
function setOverview(value: boolean) { tableVisible.value = value; menu.value = null; if (canInspect.value) { if (value) fitTable(); else view("fit"); } }
const codePage = computed(() => sourcePage(source.value, page.value));

let viewer: Viewer_Proxy | null = null;

let generation = 0;

let timeout: ReturnType<typeof setTimeout> | null = null;

let resize: ResizeObserver | null = null;

const canInspect = computed(() => loaded.value && !loading.value);



function release() {

  playing.value = false;

  source.value = ""; page.value = 0; showSource.value = false;

  if (timeout) clearTimeout(timeout);

  timeout = null;

  resize?.disconnect(); resize = null;

  if (viewer) { viewer.passThru = null; viewer.stopNozzleAnimation(); viewer.unload(); viewer = null; }

}



function clear() {
  localSourceFile.value = null; previewDocument.value = null; jobPreparation.invalidate(); preparationError.value = "";

  generation++;

  release();

  canvasGeneration.value++;

  loading.value = false; loaded.value = false;

  fileName.value = ""; error.value = ""; height.value = "";

  status.value = "Open a local G-code file or load the synthetic demo.";

}



function fail(message: string) {
  recordDiagnostic("viewer-error", message);

  generation++;

  release();

  loading.value = false; loaded.value = false;

  error.value = message;

  status.value = "Preview unavailable";

}



function applyTable() {

  if (!viewer) return;

  viewer.setBedRenderMode(0);

  const t = viewerTable.value;
  viewer.setBuildVolume({ x: { min: t.minX, max: t.minX + t.x }, y: { min: t.minY, max: t.minY + t.y }, z: { min: 0, max: 1 } });

  viewer.setBedColor("#58758b");

  // Ruler synchronization rebuilds the bed mesh; apply visibility last.
  viewer.showRuler(tableVisible.value);
  viewer.showBed(tableVisible.value);

  viewer.showWorkplace(false);

}

function fitTable() {

  if (!canInspect.value) return;

  viewer?.setDefaultFraming("bed"); viewer?.resetCamera();

}

function renderSettings() {

  if (!viewer) return;

  applyTable();

  viewer.showWorkplace(false);

  viewer.setRenderMode(colorMode.value === "feed" ? 2 : 1);

  viewer.setMeshMode(2); // Lines: no fictional cutter or stock simulation.

  viewer.setAlphaMode(false); viewer.setProgressMode(false);

  viewer.setShowTravels(travels.value); viewer.setPersistTravels(true);

  viewer.setUnprintedOpacity(0.12);

  viewer.setFeedRateColors("#24cedb", "#ff9d38");

  viewer.setAllowSeek(false); viewer.setLiveTracking(false);

  viewer.toggleNozzle(false);

}



async function render(text: string, name: string, token: number) {
  recordDiagnostic("viewer", `Renderer import begins; text characters=${text.length}`);

  try {

    validateViewerText(text);
    let rows=1;for(let i=0;i<text.length && rows<=150000;i++)if(text.charCodeAt(i)===13 || (text.charCodeAt(i)===10 && text.charCodeAt(i-1)!==13))rows++;
    if(rows>150000){loading.value=false;loaded.value=false;fileName.value=name;status.value="3D preview skipped: more than 150,000 source lines. Source monitoring and job upload remain available.";return;}
    if (token !== generation) return;

    // Defer worker creation. Hosted Vite also splits this module; the external

    // IIFE builder embeds the full dependency in the single installable bundle.

    const { Viewer_Proxy: Proxy } = await import("../renderer/viewer-cnc");

    if (token !== generation) return;

    canvasGeneration.value++;

    await nextTick();

    if (token !== generation || !canvas.value) return;

    if (!canvas.value.transferControlToOffscreen || !window.Worker) throw new Error("This viewer needs WebGL and OffscreenCanvas support. Try a current Chrome or Edge browser.");

    fileName.value = name;

    source.value = text;

    viewer = new Proxy(canvas.value);

    viewer.passThru = (event: { type: string; label?: string; end?: number; position?: number; minHeight?: number; maxHeight?: number }) => {

      if (token !== generation || !viewer) return;

      switch (event.type) {

        case "ready":
          recordDiagnostic("viewer", "Worker ready; beginning parse");

          viewer.setBackgroundColor("#090e13");

          viewer.showBed(false); viewer.showAxes(true); viewer.showRuler(true);

          viewer.showWorkplace(false); viewer.showObjectLabels(false);

          viewer.setCameraInertia(false); viewer.setDefaultFraming("print");

          // In the 3.7 TypeScript parser this flag selects CNC feed/arc geometry.

          // It does not infer cutting engagement from M3/M5 or simulate stock removal.

          viewer.setMaxFPS(30); viewer.setG1AsExtrusion(true);

          viewer.loadFile(text);

          break;

        case "progress": status.value = event.label ?? "Parsing toolpath…"; break;

        case "fileloaded":
          recordDiagnostic("viewer", "File parsed and loaded");

          if (timeout) clearTimeout(timeout); timeout = null;

          endPosition.value = Math.max(0, event.end ?? 0);

          position.value = 100;

          renderSettings();

          viewer.requestPrintBounds(); viewer.resetCamera();

          loading.value = false; loaded.value = true;

          status.value = "PREVIEW · mm · playback does not run the job";

          break;

        case "printbounds":

          height.value = Number.isFinite(event.minHeight) && Number.isFinite(event.maxHeight)

            ? `Rendered Z ${event.minHeight!.toFixed(1)} … ${event.maxHeight!.toFixed(1)} mm` : "";

          break;

        case "animationPositionUpdate":

          if (playing.value && Number.isFinite(event.position) && endPosition.value > 0) position.value = Math.min(100, Math.max(0, Math.round(event.position! / endPosition.value * 100)));

          break;

        case "animationStopped": case "animationPaused": playing.value = false; viewer.toggleNozzle(false); break;

        case "loaderror": fail("The Duet renderer could not parse this file. No toolpath is accepted."); break;

        case "loadcancelled": clear(); break;

      }

    };

    resize = new ResizeObserver(() => window.dispatchEvent(new Event("resize")));

    if (viewport.value) resize.observe(viewport.value);

    timeout = setTimeout(() => {

      if (token === generation) fail("The renderer did not finish within 60 seconds. Check WebGL support or try a smaller file.");

    }, 60_000);

  } catch (e) {

    if (token === generation) fail(e instanceof Error ? e.message : "Cannot open this file.");

  }

}



function begin() {
  localSourceFile.value = null; previewDocument.value = null; jobPreparation.invalidate(); preparationError.value = "";
  recordDiagnostic("viewer", "Local file/demo loading begins");

  generation++; release();

  loading.value = true; loaded.value = false; error.value = ""; height.value = "";

  fileName.value = ""; status.value = "Reading local file…";

  return generation;

}



async function selectFile(event: Event) {

  const target = event.target as HTMLInputElement;

  const file = target.files?.[0];

  if (!file) { recordDiagnostic("viewer-file", "File selection ended without a file"); return; }
  recordDiagnostic("viewer-file", `File selected; bytes=${file.size}`);

  const token = begin();

  try {

    if (!/\.(g|gc|gco|gcode|nc|ngc|tap|txt)$/i.test(file.name) || !Number.isSafeInteger(file.size) || file.size<=0) throw new Error("Choose a non-empty G-code file");
    localSourceFile.value=file;
    if(file.size > 20*1024*1024) {
      const sample=await file.slice(0,65536).text();
      if(sample.includes("\0") || !/\b[GM]\d+/im.test(sample)) throw new Error("File header is not supported G-code text");
      if(token!==generation)return;
      fileName.value=file.name; loading.value=false;
      status.value="3D preview skipped: file exceeds the 20 MiB visualization budget. Source monitoring and job upload remain available.";
      previewDocument.value={text:"",name:file.name,kind:"local"};
      try {if(!/synthetic.*preview|preview only/i.test(sample) && !/^(viewer-|synthetic-)/i.test(file.name))await jobPreparation.prepare(file.name,file);} catch(e){if(token===generation)preparationError.value=e instanceof Error?e.message:String(e);}
      return;
    }
    validateViewerFile(file.name, file.size);

    recordDiagnostic("viewer-file", "Local file read begins (FileReader)");
    const text = await readViewerFile(file);
    recordDiagnostic("viewer-file", `Local file read completed; characters=${text.length}`);

    if (token === generation) {
      const synthetic = /^(viewer-(?:reference|complex|modal|inch)|synthetic-cnc-demo)/i.test(file.name) || /synthetic.*preview|preview only/i.test(text.slice(0, 1000));
      previewDocument.value = { text, name: file.name, kind: synthetic ? "synthetic" : "local" };
      await render(text, file.name, token);
      if (token === generation && !synthetic) {
        try {
          await jobPreparation.prepare(file.name, text);
          if (previewDocument.value?.text === text && preparedJob.value?.phase === "ready") previewDocument.value = { ...previewDocument.value, key: preparedJob.value.path };
        } catch (e) { if (token === generation) preparationError.value = e instanceof Error ? e.message : String(e); }
      }
    }

  } catch (e) {

    if (token === generation) fail(e instanceof Error ? e.message : "Cannot read this file.");

  } finally {
    // Keep the selection alive until the read completes; allow choosing it again.
    target.value = "";
  }

}

function openFile() {
  recordDiagnostic("viewer-file", "Open File requested");
  if (!input.value) { fail("The local file picker is unavailable. Reopen the CNC page."); return; }
  input.value.click();
}

function demo() { const token = begin(); previewDocument.value = { text: CNC_VIEWER_DEMO, name: "synthetic-cnc-demo.g", kind: "synthetic" }; void render(CNC_VIEWER_DEMO, "synthetic-cnc-demo.g", token); }

function reference() { const token = begin(); previewDocument.value = { text: CNC_VIEWER_REFERENCE, name: "viewer-reference-mm.g", kind: "synthetic" }; void render(CNC_VIEWER_REFERENCE, "viewer-reference-mm.g", token); }

async function previewControllerFile() {
  const file = controllerFile.value, key = controllerFileKey.value;
  if (!file?.fileName || !key) return;
  if ((file.size ?? 0) > 20 * 1024 * 1024) {
    begin();loading.value=false;fileName.value=file.fileName;
    previewDocument.value={text:"",name:file.fileName,kind:"controller",key};
    status.value="3D preview skipped: file exceeds the 20 MiB visualization budget. Source and byte-position monitoring remain available.";
    return;
  }
  const token = begin();
  try {
    const document = await loadControllerDocument(key, file.fileName, Number(file.size), async signal => await machine.connector!.download(file.fileName!, "blob", signal) as Blob);
    const text = document.index.text;
    if (token !== generation || key !== controllerFileKey.value) return;
    validateViewerText(text);
    previewDocument.value = { text, name: file.fileName, kind: "controller", key };
    await render(text, file.fileName, token);
  } catch (e) { if (token === generation) fail(e instanceof Error ? e.message : String(e)); }
}
watch(controllerFileKey, () => invalidateControllerDocument(), { flush: "sync" });
watch(() => [controllerFileKey.value, String(machine.model.state.status).toLowerCase()], ([key, status]) => {
  if (key && !["idle", "halted", "off"].includes(status) && previewDocument.value?.key !== key && previewDocument.value?.key !== controllerFile.value?.fileName) void previewControllerFile();
});
onMounted(() => {
  const saved = previewDocument.value;
  if (saved?.text) { loading.value = true; void render(saved.text, saved.name, ++generation); }
  else if (controllerFileKey.value && String(machine.model.state.status).toLowerCase() !== "idle") void previewControllerFile();
});

function downloadReference() {

  const url = URL.createObjectURL(new Blob([CNC_VIEWER_REFERENCE], { type: "text/plain;charset=utf-8" }));

  const link = document.createElement("a"); link.href = url; link.download = "viewer-reference-mm.g"; link.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);

}

function view(direction: "top" | "front" | "side" | "fit") {

  if (!canInspect.value) return;

  if (direction === "fit") { viewer?.setDefaultFraming("print"); viewer?.resetCamera(); }

  else { viewer?.setDefaultFraming(tableVisible.value ? "bed" : "print"); viewer?.setCameraDirection(direction === "top" ? { x: 0, y: -1, z: 0 } : direction === "front" ? { x: 0, y: 0, z: 1 } : { x: -1, y: 0, z: 0 }); }

}

function pause() { if (playing.value) recordDiagnostic("viewer", "Playback paused"); viewer?.stopNozzleAnimation(); viewer?.toggleNozzle(false); playing.value = false; }

function scrub() { pause(); viewer?.updateFilePosition(Math.round(endPosition.value * position.value / 100)); }

function play() {

  if (!canInspect.value || !viewer) return;

  if (playing.value) { pause(); return; }

  if (position.value >= 100) { position.value = 0; viewer.updateFilePosition(0); }

  viewer.setAnimationSpeed(speed.value);

  // Upstream skips timed interpolation when its marker is hidden.

  // Keep its compact position cue visible; it is not a cutter model.

  viewer.toggleNozzle(true);

  playing.value = true; viewer.startNozzleAnimation();
  recordDiagnostic("viewer", "Playback started");

}

function rewind() { position.value = 0; scrub(); }

watch(viewerTable, () => { if (canInspect.value) applyTable(); }, { deep: true });
watch(tableVisible, () => { if (canInspect.value) applyTable(); });

watch(speed, () => viewer?.setAnimationSpeed(speed.value));

watch(travels, () => { if (canInspect.value) viewer?.setShowTravels(travels.value); });

watch(colorMode, () => { if (canInspect.value) viewer?.setRenderMode(colorMode.value === "feed" ? 2 : 1); });

onBeforeUnmount(() => { generation++; release(); localSourceFile.value=null; previewDocument.value=null; invalidateControllerDocument(); });

</script>



<template>
  <section class="gcode-preview panel-frame" :class="{ expanded }" aria-label="G-code viewer" @keydown.esc="menu = null">
    <div ref="viewport" class="viewer-viewport">
      <canvas :key="canvasGeneration" ref="canvas" aria-label="Interactive CNC toolpath" tabindex="0" />
      <div v-if="!loaded" class="viewer-overlay" role="status">
        <strong>{{ loading ? 'LOADING TOOLPATH' : error ? 'CANNOT RENDER' : 'LOCAL TOOLPATH PREVIEW' }}</strong>
        <span>{{ error || status }}</span>
      </div>
    </div>
    <header class="floating topbar">
      <input ref="input" class="file-input" type="file" accept=".g,.gc,.gco,.gcode,.nc,.ngc,.tap,.txt" aria-label="Local G-code file" @change="selectFile">
      <button type="button" @click="openFile">OPEN FILE</button>
      <button type="button" :aria-expanded="menu === 'file'" @click="toggleMenu('file')">FILE</button>
      <span class="file-name" :title="preparationError || fileName">{{ fileName || 'Local preview' }}{{ preparationError ? ' · PREPARE FAILED' : preparedJob ? ` · ${preparedJob.phase.toUpperCase()}` : '' }}</span>
      <button type="button" :aria-expanded="menu === 'info'" @click="toggleMenu('info')">INFO</button>
      <button type="button" :aria-pressed="expanded" @click="expanded = !expanded">{{ expanded ? 'RESTORE' : 'EXPAND' }}</button>
    </header>
    <div v-if="menu" class="floating popup" :class="menu" :aria-label="`${menu} controls`">
      <button class="close-menu" type="button" @click="menu = null" aria-label="Close viewer menu">×</button>
      <template v-if="menu === 'file'">
        <button type="button" :disabled="!controllerFileKey" @click="previewControllerFile(); menu = null">PREVIEW CONTROLLER FILE</button>
        <button type="button" @click="demo(); menu = null">LOAD DEMO</button>
        <button type="button" @click="reference(); menu = null">LOAD TEST</button>
        <button type="button" @click="downloadReference">SAVE TEST</button>
        <button type="button" :disabled="!loading && !loaded && !error" @click="clear(); menu = null">{{ loading ? 'CANCEL' : 'CLEAR' }}</button>
        <button type="button" :disabled="!canInspect" :aria-pressed="showSource" @click="showSource = !showSource; menu = null">SOURCE</button>
      </template>
      <template v-else-if="menu === 'view'">
        <button type="button" :aria-pressed="!tableVisible" @click="setOverview(false)">TOOLPATH</button>
        <button type="button" :aria-pressed="tableVisible" @click="setOverview(true)">OVERVIEW</button>
        <label><input v-model="tableVisible" type="checkbox"> TABLE</label>
        <button type="button" :disabled="!canInspect || !tableVisible" @click="fitTable">FIT TABLE</button>
        <label><input v-model="travels" type="checkbox"> RAPIDS</label>
        <label>COLOR <select v-model="colorMode"><option value="feed">FEED</option><option value="tool">TOOL</option></select></label>
        <label>SPEED <select v-model.number="speed"><option :value="1">1×</option><option :value="5">5×</option><option :value="20">20×</option></select></label>
      </template>
      <template v-else>
        <strong>PREVIEW INFO</strong>
        <p>Open File prepares a job. Start runs it after confirmation.</p>
        <p>Playback is preview only — it does not move the machine.</p>
        <p v-if="height">{{ height }}</p>
        <p v-if="preparationError" role="alert">Job preparation failed: {{ preparationError }}</p>
      </template>
    </div>
    <div v-if="showSource && loaded" class="floating source-panel" aria-label="Local G-code source">
      <div class="source-navigation">
        <button type="button" @click="showSource = false">CLOSE SOURCE</button>
        <button type="button" :disabled="codePage.page === 0" @click="page = codePage.page - 1">PREVIOUS</button>
        <span>{{ codePage.page + 1 }}/{{ codePage.pages }} · {{ codePage.count }} lines</span>
        <button type="button" :disabled="codePage.page + 1 >= codePage.pages" @click="page = codePage.page + 1">NEXT</button>
      </div>
      <pre><span v-for="row in codePage.rows" :key="row.number">{{ row.number.toString().padStart(6) }}  {{ row.text }}{{ '\n' }}</span></pre>
    </div>
    <div class="floating bottom-controls">
      <div class="controls">
        <button v-for="direction in (['fit','top','front','side'] as const)" :key="direction" type="button" :disabled="!canInspect" @click="view(direction)">{{ direction.toUpperCase() }}</button>
        <div class="playback-controls">
        <button type="button" :disabled="!canInspect" @click="play">{{ playing ? 'PAUSE' : 'PLAY' }}</button>
        <button type="button" :disabled="!canInspect" @click="rewind">REWIND</button>
        </div>
        <span class="mode-label">{{ tableVisible ? 'OVERVIEW' : 'TOOLPATH' }}</span>
        <button class="view-menu-button" type="button" :aria-expanded="menu === 'view'" @click="toggleMenu('view')">VIEW</button>
      </div>
      <div class="viewer-scrub"><label for="dwccnc-preview-position">{{ position }}%</label><input id="dwccnc-preview-position" v-model.number="position" aria-label="Preview progress" type="range" min="0" max="100" step="1" :disabled="!canInspect" @input="scrub"></div>
    </div>
  </section>
</template>
<style scoped>
.gcode-preview { position:relative; min-width:0; min-height:0; overflow:hidden; background:#090e13; }
.gcode-preview.expanded { position:fixed; z-index:2400; inset:8px; }
.viewer-viewport { position:absolute; inset:58px 0 0; overflow:hidden; }canvas { display:block; width:100%; height:100%; touch-action:none; }
.gcode-preview > .floating { position:absolute; z-index:2; background:rgba(15,24,31,.82); border:1px solid #425562; border-radius:6px; color:#c3d4df; }
.gcode-preview > .topbar { top:6px; left:6px; right:6px; display:flex; gap:8px; align-items:center; padding:5px; }.file-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:1.05rem; font-weight:700; }.file-input { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
button { min-height:34px; padding:4px 8px; border:1px solid #586b78; border-radius:5px; background:#17232c; color:#e0ebf1; font:700 .7rem ui-monospace,Consolas,monospace; }button:disabled { opacity:.4; }button:hover:not(:disabled),button[aria-pressed="true"] { border-color:#6cff00; }button:focus-visible,select:focus-visible,input:focus-visible { outline:2px solid #6cff00; outline-offset:2px; }
.bottom-controls { bottom:6px; left:6px; right:6px; padding:5px; }.controls { display:flex; flex-wrap:wrap; gap:12px; align-items:center; }.playback-controls { display:flex; gap:12px; margin-left:20px; }.view-menu-button { margin-left:auto; }.controls button { width:76px; min-height:44px; padding:6px; font-size:.78rem; touch-action:manipulation; }.mode-label { font-size:.6rem; color:#a2b8c7; }.viewer-scrub { display:flex; align-items:center; gap:8px; font-size:.65rem; margin-top:3px; }.viewer-scrub input { flex:1; min-width:0; accent-color:#6cff00; }
.popup { top:55px; left:6px; max-width:min(480px,calc(100% - 12px)); max-height:calc(100% - 140px); overflow:auto; padding:10px 40px 10px 10px; display:flex; flex-wrap:wrap; gap:8px; font-size:.75rem; }.popup.view { top:auto; bottom:88px; }.popup.info { display:block; }.popup p { margin:8px 0; }.close-menu { position:absolute; top:3px; right:3px; }.popup label { display:flex; align-items:center; gap:5px; }select { padding:4px; color:#dce8ef; background:#17232c; border:1px solid #586b78; }
.viewer-overlay { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; flex-direction:column; gap:12px; padding:60px 24px 95px; text-align:center; color:#a4bac9; }.viewer-overlay strong { color:#e2edf3; }
.source-panel { top:55px; bottom:88px; left:6px; right:6px; overflow:auto; font-size:.7rem; }.source-navigation { display:flex; gap:6px; align-items:center; padding:6px; flex-wrap:wrap; }.source-panel pre { margin:0; padding:5px 10px; font:12px ui-monospace,Consolas,monospace; white-space:pre; }
@media(max-width:700px) { .mode-label { display:none; }button { padding:4px 6px; }.file-name { font-size:.9rem; } }
</style>

<style scoped>
.popup.info { font-size:1.2rem; line-height:1.5; padding:18px 44px 18px 18px; background:#10171c; border-color:#00bfc9; }.popup.info strong { font-size:1.3rem; color:#00cbd5; }.popup.info p { margin:12px 0 0; }
</style>
