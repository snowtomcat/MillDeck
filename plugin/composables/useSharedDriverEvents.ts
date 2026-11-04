import { onMounted, ref, watch } from 'vue';
import { useMachineStore } from '@/stores/machine';
import { LAB_MODE } from '../lab/labState';
import type { DriverEventSettings } from '../domain/driverEvents';
import { parseSharedDriverEvents } from '../domain/sharedDriverEvents';
export const sharedEventsSource = ref('Browser profile');
const shared = ref<DriverEventSettings | null>(null);
let owner: unknown = null, generation = 0, pending: Promise<void> | null = null, completed = false;
function connected() {
  const machine = useMachineStore();
  return machine.isConnected && !machine.isConnecting && !machine.isReconnecting && !machine.isDisconnecting;
}
export function activeSharedDriverEvents() {
  return !LAB_MODE && connected() && owner === useMachineStore().connector ? shared.value : null;
}
export function effectiveDriverEvents(local: DriverEventSettings): DriverEventSettings {
  return activeSharedDriverEvents() ?? local;
}
export async function refreshSharedDriverEvents() {
    const machine = useMachineStore();
    if (LAB_MODE) return;
    if (!connected()) { owner = null; shared.value = null; pending = null; completed = false; generation++; sharedEventsSource.value = 'Browser profile (disconnected)'; return; }
    if (owner === machine.connector && (pending || completed)) return pending;
    owner = machine.connector; completed = false;
    const connector = owner, ticket = ++generation;
    shared.value = null;
    sharedEventsSource.value = 'Loading machine driver events…';
    pending = (async () => {
      let text: unknown;
      try { text = await machine.download({filename:'0:/sys/dwccnc-driver-events.json',type:'text'}, false, false, false); }
      catch { if (ticket === generation) sharedEventsSource.value = 'Browser profile (shared file unavailable)'; return; }
      if (ticket !== generation || machine.connector !== connector || !connected()) return;
      try {
        if (typeof text !== 'string') throw new Error('Shared driver-event file is not text');
        shared.value = parseSharedDriverEvents(text);
        sharedEventsSource.value = 'Machine file: 0:/sys/dwccnc-driver-events.json';
      } catch (error) { sharedEventsSource.value = `Shared file rejected; browser profile retained: ${error instanceof Error ? error.message : String(error)}`; }
    })().finally(() => { if (ticket === generation) { pending = null; completed = true; } });
    return pending;
}
export function useSharedDriverEvents() {
  const machine = useMachineStore();
  onMounted(() => { void refreshSharedDriverEvents(); });
  watch(() => [machine.connector, machine.isConnected, machine.isConnecting, machine.isReconnecting, machine.isDisconnecting], () => { void refreshSharedDriverEvents(); });
}
