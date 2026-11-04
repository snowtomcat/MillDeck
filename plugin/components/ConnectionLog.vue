<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { diagnosticEntries } from "../composables/browserDiagnosticBuffer";
import { pluginVersion } from "../domain/buildInfo";
import { EVENT_CATEGORIES, eventCategory, type EventCategory } from "../domain/eventFilter";
import { eventCategories, setEventFilter } from "../composables/useEventFilter";
import { DIAGNOSTIC_LIMIT } from "../domain/diagnosticLog";
const props = defineProps<{ inDialog?: boolean }>();
const entries = diagnosticEntries;
const newest = computed(() => entries.value.filter(entry => eventCategories.value.includes(eventCategory(entry.kind))).reverse());
const filterOpen = ref(false), filterPanel = ref<HTMLElement | null>(null), filterButton = ref<HTMLElement | null>(null);
const filterPosition = ref({ top: 0, left: 12 });
const labels: Record<EventCategory, string> = { job: "Job", console: "Console", command: "Commands", connection: "Connection", viewer: "Viewer", system: "System / browser" };
function toggleCategory(category: EventCategory, event: Event) { setEventFilter((event.target as HTMLInputElement).checked ? [...eventCategories.value, category] : eventCategories.value.filter(value => value !== category)); }
async function toggleFilter() {
  filterOpen.value = !filterOpen.value;
  if (!filterOpen.value) return;
  await nextTick();
  const rect = filterButton.value!.getBoundingClientRect(), width = filterPanel.value!.offsetWidth, height = filterPanel.value!.offsetHeight;
  filterPosition.value = { top: Math.max(12, rect.top - height - 8), left: Math.max(12, Math.min(rect.right - width, innerWidth - width - 12)) };
}
function dismissFilter(event: Event) { if (!filterPanel.value?.contains(event.target as Node) && !filterButton.value?.contains(event.target as Node)) filterOpen.value = false; }
function escapeFilter(event: KeyboardEvent) { if (event.key === 'Escape') filterOpen.value = false; }
onMounted(() => { document.addEventListener('pointerdown', dismissFilter, true); document.addEventListener('keydown', escapeFilter); });
onUnmounted(() => { document.removeEventListener('pointerdown', dismissFilter, true); document.removeEventListener('keydown', escapeFilter); });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function time(value: string) { return new Date(value).toLocaleTimeString(undefined, { hour12: false }); }
function save() {
  const payload = { pluginVersion, exportedAt: new Date().toISOString(), timeZone: zone, displayFilter: eventCategories.value,
    note: `Browser diagnostics only; no G-code file contents. CNC-route monitoring, memory-only, up to ${DIAGNOSTIC_LIMIT} events. Review before sharing.`, entries: entries.value };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url;
  link.download = `dwccnc-diagnostics-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>
<template>
  <section class="connection-log panel-frame" aria-label="Connection diagnostics">
    <div class="log-tools"><button ref="filterButton" class="save-diagnostics" type="button" aria-label="Filter events" :aria-expanded="filterOpen" @click="toggleFilter">FILTER{{ eventCategories.length === EVENT_CATEGORIES.length ? '' : ' *' }}</button><button class="save-diagnostics" type="button" :title="`Export all ${entries.length}/${DIAGNOSTIC_LIMIT} events · ${zone}`" @click="save">SAVE DIAGNOSTICS</button></div>
    <Teleport to="body" :disabled="props.inDialog"><div v-if="filterOpen" ref="filterPanel" class="event-filter" role="dialog" aria-label="Event log filter" :style="{ top: `${filterPosition.top}px`, left: `${filterPosition.left}px` }"><strong>EVENT FILTER</strong><div class="filter-presets"><button type="button" @click="setEventFilter(['job', 'console'])">JOB + CONSOLE</button><button type="button" @click="setEventFilter([...EVENT_CATEGORIES])">ALL EVENTS</button></div><label v-for="category in EVENT_CATEGORIES" :key="category"><input type="checkbox" :checked="eventCategories.includes(category)" @change="toggleCategory(category, $event)">{{ labels[category] }}</label><small>Display filter only. Saved diagnostics include all collected events.</small></div></Teleport>
    <div class="events"><div v-for="entry in newest" :key="entry.id" class="event"><time :title="`${entry.timestamp} · ${entry.timeSource} time`">{{ time(entry.timestamp) }}</time><span><b>[{{ entry.kind }}]</b> {{ entry.message }}</span></div></div>
  </section>
</template>
<style scoped>
.connection-log { position:relative; display:flex; flex-direction:column; min-height:0; overflow:hidden; color:#ff7b00; font:700 1rem ui-monospace,Consolas,monospace; }
.save-diagnostics { position:absolute; z-index:2; top:4px; right:28px; background:transparent; color:#bbc7cc; border:1px solid #58656c; border-radius:4px; padding:6px 8px; font:inherit; font-size:.65rem; cursor:pointer; }.save-diagnostics:hover,.save-diagnostics:focus-visible { background:#15222c; color:#fff; }
.events { overflow:auto; min-height:0; padding:4px 8px; }.event { display:flex; gap:10px; padding:2px 0; white-space:pre-wrap; overflow-wrap:anywhere; }.event time { color:#aeb8be; flex-shrink:0; }.event b { font-weight:inherit; color:#aeb8be; }
.events { flex:1; }.event:first-child { padding-right:145px; }
</style>

<style scoped>
.log-tools { position:absolute; z-index:2; top:4px; right:28px; display:flex; gap:6px; }.log-tools .save-diagnostics { position:static; }.event:first-child { padding-right:230px; }
.event-filter { position:fixed; z-index:200; box-sizing:border-box; width:min(360px,calc(100vw - 24px)); padding:20px; border:2px solid #00cbd5; border-radius:10px; background:#10171c; color:#fff; font:500 1.1rem ui-monospace,Consolas,monospace; box-shadow:0 8px 24px #000b; }.event-filter strong { color:#00cbd5; }.filter-presets { display:flex; gap:8px; margin:14px 0; }.filter-presets button { padding:12px 8px; border:1px solid #00cbd5; background:#17232c; color:#fff; font:inherit; font-size:.85rem; }.event-filter label { display:flex; align-items:center; gap:12px; min-height:40px; }.event-filter input { width:24px; height:24px; }.event-filter small { display:block; margin-top:12px; line-height:1.4; color:#b9c6ca; }
</style>
