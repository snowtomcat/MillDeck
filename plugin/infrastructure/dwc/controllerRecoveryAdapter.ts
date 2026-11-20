import { ref } from 'vue';
import { validatePolicyPath } from '../../domain/controllerSetup';
import { useMachineStore } from '@/stores/machine';
import { LAB_MODE, selectedScenario, labConnected, useCncLab } from '../../lab/labState';
import { assertRecoveryAdmission, assertRestartOutcome, controllerStatus, controllerUptime, policyCode, policyEnabled, policyResponse, FAULT_RESPONSES, type FaultResponse, startupLoadsPolicy, record, HANDLER_PATH, POLICY_PATH } from '../../domain/driverEmergency';
import { assertSuccessfulReply } from '../../domain/modelFeedback';
import { resetInProgress, controllerRecoveryInProgress } from '../../composables/recoveryActivity';
import { recordDiagnostic } from '../../composables/browserDiagnosticBuffer';
import handlerText from '../../controller/driver-error.g?raw';
export const controllerRecoveryBusy = controllerRecoveryInProgress;
export const emergencyPolicy = ref<{ enabled: boolean | null; response?: FaultResponse; verified: boolean; message: string }>({ enabled: null, verified: false, message: 'Controller setup required' });
export const syntheticControllerFiles = new Map<string,string>([['0:/sys/config.g','; Synthetic controller startup\n']]);
const labResponse = ref<FaultResponse>('emergency');
let labUptime = 100;
export function applySyntheticEmergencyPolicy(choice: FaultResponse | boolean): void {
  if (!LAB_MODE) throw new Error('Synthetic policy is available only in Mock Lab');
  labResponse.value=typeof choice==='boolean'?(choice?'emergency':'experimental'):choice;
}
export function emergencyModel(): unknown {
  if (!LAB_MODE) return useMachineStore().model;
  const source = record(selectedScenario.value.driverFaultFixture?.model);
  const globals = source.global instanceof Map ? Object.fromEntries(source.global) : record(source.global);
  return { ...source, state: { ...record(source.state), status: selectedScenario.value.machineStatus.toLowerCase(), upTime: labUptime },
    global: { mdFaultPolicyVersion: 2, mdFaultResponse: labResponse.value, mdFaultStopEnabled: labResponse.value==='emergency', ...globals } };
}
export function emergencyConnected(): boolean {
  if (LAB_MODE) return labConnected.value;
  const m = useMachineStore();
  return m.isConnected && !m.isConnecting && !m.isReconnecting && !m.isDisconnecting;
}
function assertConnection(connector: unknown): void {
  if (!emergencyConnected() || (!LAB_MODE && useMachineStore().connector !== connector)) throw new Error('Controller connection changed; confirm again');
}
export async function freshControllerModel(): Promise<unknown> {
  if (!emergencyConnected()) throw new Error('Stable controller connection required');
  if (LAB_MODE) return JSON.parse(JSON.stringify(emergencyModel()));
  const machine = useMachineStore();
  const host = String(machine.connector?.hostname ?? '');
  if (new URL(host.includes('://') ? host : `${location.protocol}//${host}`).host !== location.host) throw new Error('Open DWC directly on the connected controller');
  const url = machine.isSbcMode ? '/machine/status' : '/rr_model?key=&flags=d99f';
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Fresh controller snapshot failed (${response.status})`);
  const data: unknown = await response.json();
  const model = machine.isSbcMode ? data : record(data).result;
  if (controllerUptime(model) === null || controllerStatus(model) === 'unknown') throw new Error('Incomplete fresh controller snapshot');
  return model;
}
const normalized = (text: string) => text.replace(/\r\n/g, '\n');
export async function refreshEmergencyPolicy(policyPath: string = POLICY_PATH): Promise<void> {
  validatePolicyPath(policyPath);
  emergencyPolicy.value = { enabled: null, verified: false, message: 'Checking controller setup...' };
  const machine = useMachineStore(), connector = machine.connector;
  try {
    const model = await freshControllerModel();
    const response = policyResponse(model), enabled = policyEnabled(model);
    if (LAB_MODE) {
      if (enabled===null || syntheticControllerFiles.get(HANDLER_PATH)!==handlerText || syntheticControllerFiles.get(policyPath)!==policyCode(response!) || !startupLoadsPolicy(syntheticControllerFiles.get('0:/sys/config.g')??'',policyPath)) throw new Error('Synthetic companion not installed or policy not verified; use the setup wizard');
      emergencyPolicy.value={enabled,response:response!,verified:true,message:'Synthetic configuration verified; not hardware acceptance'}; return;
    }
    const handler = await machine.download({ filename: HANDLER_PATH, type: 'text' }, false, false, false);
    const policy = await machine.download({ filename: policyPath, type: 'text' }, false, false, false);
    const startup = await machine.download({ filename: '0:/sys/config.g', type: 'text' }, false, false, false);
    assertConnection(connector);
    if (typeof startup !== 'string' || !startupLoadsPolicy(startup, policyPath)) throw new Error('Controller setup required: verified top-level startup policy call missing');
    if (enabled === null || typeof handler !== 'string' || normalized(handler) !== handlerText || typeof policy !== 'string' || normalized(policy) !== policyCode(response!)) throw new Error('Controller setup required: install the reviewed companion and startup policy');
    emergencyPolicy.value = { enabled, response:response!, verified: true, message: 'Controller response: '+response };
  } catch (error) {
    emergencyPolicy.value = { enabled: null, verified: false, message: error instanceof Error ? error.message : String(error) };
  }
}
export async function saveEmergencyPolicy(enabled: boolean, confirmed: boolean, policyPath: string = POLICY_PATH): Promise<void> {
  return saveFaultResponse(enabled?'emergency':'experimental',confirmed,policyPath);
}
export async function saveFaultResponse(response: FaultResponse, confirmed: boolean, policyPath: string = POLICY_PATH): Promise<void> {
  if(!FAULT_RESPONSES.includes(response))throw new Error('Invalid driver fault response');
  validatePolicyPath(policyPath);
  if (!confirmed || controllerRecoveryBusy.value || resetInProgress.value) throw new Error('Confirm the machine-wide safety change; recovery must be idle');
  controllerRecoveryBusy.value = true;
  const machine = useMachineStore(), connector = machine.connector;
  try {
    await refreshEmergencyPolicy(policyPath);
    if (!emergencyPolicy.value.verified) throw new Error('Install and verify the controller companion first');
    const before = await freshControllerModel();
    if (controllerStatus(before) !== 'idle') throw new Error('Policy changes require IDLE');
    assertConnection(connector);
    const code = policyCode(response!);
    if (LAB_MODE) {
      useCncLab().recordCommand(`LAB FAULT_RESPONSE=${response}`, 'Shared fault policy'); labResponse.value=response; syntheticControllerFiles.set(policyPath,code);
    } else {
      await machine.upload({ filename: policyPath, content: new Blob([code], {type:'text/plain'}) }, false, false, false);
      const saved = await machine.download({filename: policyPath, type:'text'}, false, false, false);
      if (saved !== code) throw new Error('Policy write not verified; runtime policy was not applied');
      const check = await freshControllerModel();
      assertConnection(connector);
      if (controllerStatus(check) !== 'idle' || controllerUptime(check)! < controllerUptime(before)!) throw new Error('Controller state changed; saved policy needs review before startup');
      assertSuccessfulReply(await machine.sendCode(`M98 P"${policyPath}"`, false, true));
    }
    await refreshEmergencyPolicy(policyPath);
    if (!emergencyPolicy.value.verified || emergencyPolicy.value.response !== response) throw new Error('Policy application not verified; inspect controller files before reboot');
  } catch (error) {
    emergencyPolicy.value = {enabled:null, verified:false, message:'Policy update not verified; inspect saved file before reboot'};
    throw error;
  } finally { controllerRecoveryBusy.value = false; }
}
export async function recoverController(confirmed: boolean): Promise<string> {
  if (controllerRecoveryBusy.value || resetInProgress.value) throw new Error('Another recovery operation is pending');
  controllerRecoveryBusy.value = true;
  const machine = useMachineStore(), connector = machine.connector;
  try {
    const before = await freshControllerModel();
    assertRecoveryAdmission(before, confirmed);
    assertConnection(connector);
    if (!LAB_MODE && controllerStatus(machine.model) !== 'halted') throw new Error('Cached controller state changed; confirm again');
    if (LAB_MODE) {
      useCncLab().recordCommand('M999', 'SIMULATED controller recovery');
      selectedScenario.value.machineStatus = 'IDLE';
      selectedScenario.value.axes.forEach(axis => { axis.homed = false; });
      labUptime = 1;
      const source = record(selectedScenario.value.driverFaultFixture?.model);
      const globals = source.global;
      if (globals instanceof Map) globals.set('mdFaultValid', false);
      else if (globals && typeof globals === 'object') record(globals).mdFaultValid = false;
      const boards = source.boards;
      if (Array.isArray(boards)) boards.forEach(board => { const drivers = record(board).drivers; if (Array.isArray(drivers)) drivers.forEach(driver => { record(driver).status = 0; }); });
      assertRestartOutcome(before, await freshControllerModel());
    } else {
      // Exactly one request. A lost response is not permission to retry or send any motion.
      let reply: unknown;
      try { reply = await machine.sendCode('M999', false, true); }
      catch (error) { recordDiagnostic('controller-recovery', `Restart reply unavailable: ${error instanceof Error ? error.message : String(error)}`); }
      if (reply !== undefined) assertSuccessfulReply(reply);
      const deadline = performance.now() + 30000;
      let verified = false;
      while (performance.now() < deadline) {
        // A connector replacement is a different session and needs explicit operator review.
        if (machine.connector !== connector) throw new Error('Connection identity changed during recovery; inspect controller before retrying');
        if (emergencyConnected()) {
          try { const after = await freshControllerModel(); assertRestartOutcome(before, after); verified = true; break; } catch { /* No automatic resend. */ }
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!verified) throw new Error('Recovery not verified. Inspect persistent faults and startup configuration; do not retry automatically.');
    }
    recordDiagnostic('controller-recovery', 'Controller restart verified. Position is not trusted; Home/Square separately.');
    return 'Controller restart verified. Inspect all driver statuses. HOME / SQUARE REQUIRED before motion.';
  } finally { controllerRecoveryBusy.value = false; }
}
