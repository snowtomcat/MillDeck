import { manualRecoveryPermitted } from '../../domain/driverEmergency';
import { useMachineStore } from '@/stores/machine';
import { normalizeProfile } from '../../domain/machineProfile';
import { useCacheStore } from '@/stores/cache';
import { assertResetAdmission, assertResetSafeState, assertResetOutcome, driverResetCode, resetFeedbackMapping, requireResetTargets } from '../../domain/driverReset';
import { sendCncCode } from './commandAdapter';
import { LAB_MODE, selectedScenario, labConnected } from '../../lab/labState';
import { recordDiagnostic } from '../../composables/browserDiagnosticBuffer';
import { resetInProgress, controllerRecoveryInProgress } from '../../composables/recoveryActivity';
import { activeSharedDriverEvents, effectiveDriverEvents } from '../../composables/useSharedDriverEvents';
export { resetInProgress };
export async function freshResetModel(): Promise<any> {
  if (LAB_MODE) { if (!labConnected.value) throw new Error('Lab disconnected'); return selectedScenario.value.driverFaultFixture?.model ?? {}; }
  const machine = useMachineStore();
  if (!machine.isConnected || machine.isConnecting || machine.isReconnecting || machine.isDisconnecting || !machine.isSbcMode) throw new Error('Connected SBC session required');
  // Same-origin DSF only. Never send credentials to another origin or fall back
  // to cached globals when the independent snapshot cannot be obtained.
  const hostname = new URL(String(machine.connector?.hostname).includes('://') ? String(machine.connector?.hostname) : `${location.protocol}//${machine.connector?.hostname}`).host;
  if (hostname !== location.host) throw new Error('Open DWC directly on the connected SBC to reset drivers');
  const response = await fetch('/machine/status', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Status snapshot failed (${response.status})`);
  return response.json();
}
export async function requestDriverReset(axis: string, operatorConfirmed = false): Promise<string> {
  if (controllerRecoveryInProgress.value) throw new Error('Controller recovery is pending');
  if (resetInProgress.value) throw new Error('Another driver reset is pending');
  resetInProgress.value = true;
  const machine = useMachineStore(), connector = machine.connector;
  try {
    const profile = normalizeProfile(useCacheStore().plugins.DWCCNC?.machineProfile);
    if (!profile.experimentalDriverRecovery) throw new Error('Experimental manual driver recovery is not enabled');
    profile.driverEvents = effectiveDriverEvents(profile.driverEvents);
    const shared = Boolean(activeSharedDriverEvents());
    const configuration = JSON.stringify([profile.experimentalDriverRecovery, profile.driverReset, profile.driverEvents, !profile.driverEvents.enabled && shared]);
    const binding = profile.driverReset.axes.find(item => item.axis === axis);
    const mapping = binding && resetFeedbackMapping(binding, profile.driverEvents, shared);
    if (!profile.driverReset.enabled || !binding || !mapping) throw new Error('Reviewed reset binding and driver event mapping required');
    const before = await freshResetModel();
    if (!manualRecoveryPermitted(before)) throw new Error('Manual reset requires the controller Experimental recovery mode');
    assertResetAdmission(before, binding, mapping, profile.driverReset.spindleVerification, operatorConfirmed);
    const targets = requireResetTargets(before, binding).join(',');
    const current = normalizeProfile(useCacheStore().plugins.DWCCNC?.machineProfile);
    current.driverEvents = effectiveDriverEvents(current.driverEvents);
    if (configuration !== JSON.stringify([current.experimentalDriverRecovery, current.driverReset, current.driverEvents, !current.driverEvents.enabled && Boolean(activeSharedDriverEvents())])) throw new Error('Reset configuration changed; confirm again');
    if (!LAB_MODE && (machine.connector !== connector || !machine.isConnected || machine.isReconnecting)) throw new Error('Connection changed before reset');
    const operation = (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647) + 1;
    await sendCncCode(driverResetCode(binding, operation, profile.driverReset.spindleVerification), `Reset ${axis === 'Y' ? 'Y drivers' : axis + ' driver'}`, { allowedStatuses: ['idle'], requiredHomedAxes: [], requiresJob: false, recoveryMode: 'stop' });
    let after: any;
    const deadline = performance.now() + 10000;
    do {
      after = await freshResetModel();
      if (!LAB_MODE && (connector !== machine.connector || !machine.isConnected || machine.isConnecting || machine.isReconnecting || machine.isDisconnecting)) throw new Error('Connection changed during reset; inspect controller');
      if (typeof before.state?.upTime !== 'number' || typeof after.state?.upTime !== 'number' || after.state.upTime < before.state.upTime) throw new Error('Controller session could not be verified');
      const globals = after.global instanceof Map ? Object.fromEntries(after.global) : after.global;
      if (globals?.cncResetOperation === operation && ['success', 'failed'].includes(globals?.cncResetOutcome)) break;
      if (LAB_MODE) break; // Synthetic fixtures never pretend a real reset completed.
      await new Promise(resolve => setTimeout(resolve, 250));
    } while (performance.now() < deadline);
    if (requireResetTargets(after, binding).join(',') !== targets) throw new Error('Controller driver assignment changed during reset');
    assertResetSafeState(after, profile.driverReset.spindleVerification, operatorConfirmed);
    assertResetOutcome(after, binding, mapping, operation);
    const result = `${axis}: reset readback clear. ${axis === 'Y' ? 'Home / square Y' : 'Home ' + axis} separately before movement. Position is not verified.`;
    recordDiagnostic('driver-reset', result); return result;
  } catch (error) { recordDiagnostic('driver-reset', `FAILED / UNVERIFIED: ${error instanceof Error ? error.message : String(error)}`); throw error; }
  finally { resetInProgress.value = false; }
}
