<script setup lang="ts">
import { ref } from "vue";
import { useCncLab } from "./labState";
const lab = useCncLab();
const expanded = ref(false);
function saveLog() {
  const entries = lab.commandLog.value;
  if (!entries.length) return;
  const text = "DWCCNC VIRTUAL COMMAND LOG\nSIMULATED ONLY - no machine commands\nNewest first; current browser session\n\n" + entries.map(entry => `${entry.timestamp}\t${entry.label}\t${entry.code}\t${entry.result}`).join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = `dwccnc-command-log-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>
<template>
  <section class="log-card" :class="{ expanded }" aria-label="Virtual command log" @keydown.esc="expanded = false">
    <header><button class="log-clear" type="button" :disabled="lab.commandLog.value.length === 0" @click="lab.clearCommands">CLEAR</button><strong>VIRTUAL COMMAND LOG</strong><span v-if="expanded" class="log-count">{{ lab.commandLog.value.length }} entries · newest first · this session</span><div class="log-actions">
      <button type="button" :disabled="lab.commandLog.value.length === 0" @click="saveLog">SAVE LOG</button>
      <button type="button" :aria-pressed="expanded" @click="expanded = !expanded">{{ expanded ? 'RESTORE' : 'EXPAND' }}</button>
    </div></header>
    <div class="log-body"><span v-if="lab.commandLog.value.length === 0" class="empty">SIMULATED COMMANDS WILL APPEAR HERE — NOTHING IS SENT TO A MACHINE</span><div v-for="entry in lab.commandLog.value" :key="entry.id" class="log-row"><time>{{ entry.timestamp }}</time><b :title="entry.label">{{ entry.label }}</b><code :title="entry.code">{{ entry.code }}</code><em :title="entry.result">{{ entry.result === "SIMULATED" ? "SIM" : entry.result }}</em></div></div>
  </section>
</template>
<style scoped>
.log-card { display:flex; flex-direction:column; min-height:0; overflow:hidden; border:2px solid #55595c; border-radius:10px; background:#020303; }
.log-card.expanded { position:fixed; z-index:2500; inset:8px; }
.log-card header { display:flex; flex-shrink:0; min-height:32px; align-items:center; gap:8px; padding:0 10px; border-bottom:1px solid #333; color:#aeb8be; font-size:.74rem; }
.log-actions { display:flex; flex-shrink:0; gap:12px; margin-left:auto; padding-left:16px; }.log-clear { flex-shrink:0; margin-right:8px; }.log-count { font-size:.65rem; }
.log-card header button { min-height:28px; padding:2px 6px; border:1px solid #666; border-radius:4px; background:#17191b; color:#ddd; font:700 .68rem ui-monospace,Consolas,monospace; }button:disabled { opacity:.4; }button:focus-visible { outline:2px solid #6cff00; }
.log-card:not(.expanded) .log-body { max-height:136px; }.log-body { flex:1; min-height:0; overflow:auto; padding:3px 8px; color:#ff7900; font:700 1rem ui-monospace,"Cascadia Mono",Consolas,monospace; }
.log-row { display:grid; grid-template-columns:110px minmax(90px,1fr) minmax(120px,2fr) 82px; gap:8px; height:26px; box-sizing:border-box; line-height:25px; border-bottom:1px solid #222; }
.log-row time { color:#89959c; white-space:nowrap; }.log-row b,.log-row code,.log-row em { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.log-row code { color:#ff7900; font-size:inherit; }.log-row em { color:#3de35d; font-style:normal; }
.expanded .log-row { height:auto; min-height:26px; grid-template-columns:110px minmax(160px,1fr) minmax(240px,3fr) 90px; }.expanded .log-row code { white-space:normal; overflow-wrap:anywhere; }
.empty { display:block; font-size:.7rem; padding:10px 0; }
@media(max-width:700px) { .log-count { display:none; }.log-card header strong { font-size:.65rem; }.log-row { gap:5px; grid-template-columns:105px minmax(65px,1fr) minmax(100px,2fr) 76px; } }
</style>
