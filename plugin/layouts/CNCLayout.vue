<script setup lang="ts">
import { useSettingsStore } from "@/stores/settings";
import { useRouter } from "vue-router";

const router = useRouter();
const settings = useSettingsStore();

function openCncControl() {
  void router.push("/Plugins/DWCCNC");
}

function returnToDwc() {
  settings.useCustomLayout = false;
}
</script>

<template>
  <div class="cnc-shell">
    <header class="cnc-shell-header">
      <button type="button" class="brand" @click="openCncControl">DWC CNC</button>
      <nav>
        <button type="button" @click="openCncControl">CNC Control</button>
        <button type="button" @click="returnToDwc">Standard DWC</button>
      </nav>
    </header>
    <main class="cnc-shell-main">
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.cnc-shell { min-height: 100vh; background: #0b0e11; color: #eef1f4; }
.cnc-shell-header { display: flex; min-height: 56px; align-items: center; justify-content: space-between; padding: 0 16px; border-bottom: 1px solid rgba(255, 159, 26, 0.4); background: #15191d; }
.cnc-shell-header button { min-height: 38px; padding: 0 14px; border: 1px solid rgba(255, 159, 26, 0.5); border-radius: 7px; background: #20252a; color: #eef1f4; cursor: pointer; }
.cnc-shell-header nav { display: flex; gap: 8px; }
.cnc-shell-header .brand { border-color: #ff9f1a; color: #ffb347; font-weight: 800; letter-spacing: 0.08em; }
.cnc-shell-main { min-height: calc(100vh - 56px); }
</style>
