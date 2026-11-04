import { computed } from "vue";
import { effectiveDriverEvents, useSharedDriverEvents } from './useSharedDriverEvents';
import { useCacheStore } from "@/stores/cache";

import {
  cloneProfile,
  DEFAULT_CNC_PROFILE,
  normalizeProfile,
  blockedProfile,
  type CncMachineProfile,
} from "../domain/machineProfile";
import { LAB_MODE } from "../lab/labState";

const PLUGIN_ID = "DWCCNC";
const PROFILE_KEY = "machineProfile";
const LAB_PROFILE_KEY = "dwccnc.lab.machineProfile.v1";
let labProfileLoaded = false;

export function useCncSettings() {
  useSharedDriverEvents();
  const cache = useCacheStore();
  cache.registerPluginData(PLUGIN_ID, PROFILE_KEY, cloneProfile(DEFAULT_CNC_PROFILE));
  if (LAB_MODE && !labProfileLoaded) {
    labProfileLoaded = true;
    try {
      const saved = window.localStorage.getItem(LAB_PROFILE_KEY);
      if (saved) {
        // Keep unvalidated source in memory so an invalid saved profile blocks controls.
        // Loading never rewrites the original localStorage entry.
        let source: unknown;
        try { source = JSON.parse(saved); if (source === null) source = saved; } catch { source = saved; }
        cache.setPluginData(PLUGIN_ID, PROFILE_KEY, source);
      }
    } catch (error) {
      console.warn("Unable to load the DWCCNC Lab profile", error);
    }
  }

  const admitted = computed(() => {
    try { return { profile: normalizeProfile(cache.plugins[PLUGIN_ID]?.[PROFILE_KEY]), error: null }; }
    catch (error) { return { profile: blockedProfile(), error: error instanceof Error ? error.message : String(error) }; }
  });
  const profileError = computed(() => admitted.value.error);
  const profile = computed<CncMachineProfile>({
    get: () => ({ ...admitted.value.profile, driverEvents: effectiveDriverEvents(admitted.value.profile.driverEvents) }),
    set: (value) => cache.setPluginData(PLUGIN_ID, PROFILE_KEY, normalizeProfile(value)),
  });

  function resetProfile() {
    profile.value = cloneProfile(DEFAULT_CNC_PROFILE);
  }

  async function saveProfile(value: CncMachineProfile) {
    profile.value = cloneProfile(value);
    if (LAB_MODE) window.localStorage.setItem(LAB_PROFILE_KEY, JSON.stringify(profile.value));
    await cache.save();
  }

  async function resetAndSaveProfile() {
    resetProfile();
    if (LAB_MODE) window.localStorage.setItem(LAB_PROFILE_KEY, JSON.stringify(profile.value));
    await cache.save();
  }

  return { profile, profileError, resetAndSaveProfile, resetProfile, saveProfile };
}
