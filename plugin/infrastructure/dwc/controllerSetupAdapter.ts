import { useMachineStore } from '@/stores/machine';
import { LAB_MODE, useCncLab } from '../../lab/labState';
import { controllerStatus, controllerUptime, HANDLER_PATH, POLICY_PATH, policyCode, policyFileResponse, record } from '../../domain/driverEmergency';
import { makeSetupPlan, validateMacroPath, validatePolicyPath, type SetupFiles, type SetupPlan } from '../../domain/controllerSetup';
import { freshControllerModel, emergencyConnected, controllerRecoveryBusy, refreshEmergencyPolicy, emergencyPolicy, applySyntheticEmergencyPolicy, syntheticControllerFiles } from './controllerRecoveryAdapter';
import { resetInProgress } from '../../composables/recoveryActivity';
import { assertSuccessfulReply } from '../../domain/modelFeedback';
import handlerText from '../../controller/driver-error.g?raw';
const inspectedPlans = new WeakMap<SetupPlan, { connector: unknown; uptime: number; snapshot: string }>();
const labFiles = syntheticControllerFiles;
const normalize = (text: string) => text.replace(/\r\n/g, '\n');
function assertSession(connector: unknown): void {
  if (!emergencyConnected() || (!LAB_MODE && useMachineStore().connector !== connector)) throw new Error('Connection changed; inspect again');
}
async function readFile(filename: string, optional = false): Promise<string | null> {
  if (LAB_MODE) {if(labFiles.has(filename)) return labFiles.get(filename)!; if(optional)return null; throw new Error('Synthetic file missing: '+filename);}
  try {
    const data: unknown = await useMachineStore().download({filename,type:'text'},false,false,false);
    if (typeof data !== 'string') throw new Error('Unexpected controller file response');
    return data;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (optional && (record(error).status === 404 || (message.includes(filename) && /\bnot found\b/i.test(message)))) return null;
    throw error;
  }
}
async function readSetup(path: string): Promise<SetupFiles> {
  const handler = await readFile(HANDLER_PATH,true), policy = await readFile(path,true), startup = await readFile('0:/sys/config.g');
  if (startup === null) throw new Error('Existing config.g required; never create a replacement startup file');
  return {handler,policy,startup};
}
export async function inspectManagedSetup(path = POLICY_PATH): Promise<SetupPlan> {
  validatePolicyPath(path);
  const connector = useMachineStore().connector;
  const model = await freshControllerModel();
  const files = await readSetup(path); assertSession(connector);
  const plan = makeSetupPlan(files,handlerText,path);
  inspectedPlans.set(plan,{connector,uptime:controllerUptime(model)!,snapshot:JSON.stringify(plan)});
  return plan;
}
async function writeVerified(path: string, content: string): Promise<void> {
  const machine = useMachineStore();
  if(LAB_MODE) labFiles.set(path,content);
  else await machine.upload({filename:path,content:new Blob([content],{type:'text/plain'})},false,false,false);
  if (await readFile(path) !== content) throw new Error('Controller file readback mismatch: ' + path);
}
export async function installManagedSetup(plan: SetupPlan, confirmed: boolean, replaceConfirmed: boolean): Promise<string[]> {
  if (!confirmed || controllerRecoveryBusy.value || resetInProgress.value) throw new Error('Review the file plan and confirm installation; recovery must be idle');
  validatePolicyPath(plan.policyPath);
  const ticket=inspectedPlans.get(plan);
  if(!ticket || ticket.snapshot!==JSON.stringify(plan)) throw new Error('Plan missing or changed; inspect again');
  assertSession(ticket.connector);
  inspectedPlans.delete(plan);
  controllerRecoveryBusy.value = true;
  const connector = useMachineStore().connector, backups: string[] = [];
  let wrote = false;
  try {
    const before = await freshControllerModel();
    if (controllerUptime(before)! < ticket.uptime) throw new Error('Controller restarted since inspection; inspect again');
    if (controllerStatus(before) !== 'idle') throw new Error('Installation requires IDLE');
    const current = await readSetup(plan.policyPath); assertSession(connector);
    const verified = makeSetupPlan(current,handlerText,plan.policyPath);
    if (JSON.stringify(verified) !== JSON.stringify(plan)) throw new Error('Controller files or plan changed; inspect again');
    if (verified.replacesCustom && !replaceConfirmed) throw new Error('Existing custom handler requires separate review and replacement confirmation');
    const stamp = new Date().toISOString().replace(/[^0-9]/g,'') + '-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
    // All existing changed files are backed up before the first active file is written.
    for (const [i,file] of verified.files.entries()) if (file.before !== null) {
      const backup = `0:/sys/milldeck-backup-${stamp}-${i}.g`;
      if (await readFile(backup,true) !== null) throw new Error('Backup filename already exists; inspect again');
      assertSession(connector); await writeVerified(backup,file.before); assertSession(connector); backups.push(backup);
    }
    for (const file of verified.files) {
      const model = await freshControllerModel(); assertSession(connector);
      const uptime = controllerUptime(model), original = controllerUptime(before);
      if (controllerStatus(model) !== 'idle' || uptime === null || original === null || uptime < original) throw new Error('Controller state changed during setup');
      if (await readFile(file.path,true) !== file.before) throw new Error('Concurrent controller file change; inspect before continuing');
      assertSession(connector); wrote=true; await writeVerified(file.path,file.after); assertSession(connector);
    }
    const expected={...current};
    for(const file of verified.files) {if(file.path===HANDLER_PATH) expected.handler=file.after; else if(file.path===plan.policyPath) expected.policy=file.after; else expected.startup=file.after;}
    if(JSON.stringify(await readSetup(plan.policyPath))!==JSON.stringify(expected)) throw new Error('Final installed file set changed; inspect before reboot');
    assertSession(connector);
    if(LAB_MODE) useCncLab().recordCommand('LAB COMPANION FILE INSTALL','SIMULATED virtual files only; no G-code');
    return backups;
  } catch (error) {
    if (wrote) throw new Error(`Installation incomplete; do not reboot or test faults. No activation command sent. Backups: ${backups.join(', ') || 'no previous changed files'}. ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  } finally {
    emergencyPolicy.value={enabled:null,verified:false,message:'Check controller setup; file installation alone does not verify active protection'};
    controllerRecoveryBusy.value=false;
  }
}
export async function activateManagedSetup(path: string, confirmed: boolean): Promise<void> {
  validatePolicyPath(path);
  if (!confirmed || controllerRecoveryBusy.value || resetInProgress.value) throw new Error('Explicit policy activation confirmation required');
  controllerRecoveryBusy.value=true;
  const machine=useMachineStore(), connector=machine.connector;
  try {
    const model=await freshControllerModel();
    if(controllerStatus(model)!=='idle') throw new Error('Policy activation requires IDLE');
    const files=await readSetup(path);
    if(files.handler===null || normalize(files.handler)!==normalize(handlerText) || files.policy===null || policyFileResponse(files.policy)===null || makeSetupPlan(files,handlerText,path).files.length) throw new Error('Install and read back the reviewed managed setup first');
    const check=await freshControllerModel(); assertSession(connector);
    if((!LAB_MODE && controllerStatus(machine.model)!=='idle') || controllerStatus(check)!=='idle' || controllerUptime(check)===null || controllerUptime(check)! < controllerUptime(model)!) throw new Error('Controller state changed; inspect again');
    if(!LAB_MODE) assertSuccessfulReply(await machine.sendCode(`M98 P"${path}"`,false,true));
    else {applySyntheticEmergencyPolicy(policyFileResponse(files.policy)!);useCncLab().recordCommand('LAB COMPANION POLICY LOAD','SIMULATED policy activation');}
    await refreshEmergencyPolicy(path);
    if(!emergencyPolicy.value.verified) throw new Error('Activation not verified; inspect controller before reboot');
  } catch(error) {emergencyPolicy.value={enabled:null,verified:false,message:'Activation not verified; inspect controller before reboot'};throw error;}
  finally {controllerRecoveryBusy.value=false;}
}
export async function inspectCustomSetup(path: string): Promise<string> {
  validateMacroPath(path);
  const connector=useMachineStore().connector;
  await freshControllerModel();
  const custom=await readFile(path);const hook=path===HANDLER_PATH?custom:await readFile(HANDLER_PATH,true);
  assertSession(connector);
  const linked=path===HANDLER_PATH || Boolean(hook?.split(/\r?\n/).some(line=>line.trim().startsWith('M98 ') && line.includes(`P"${path}"`)));
  return `File readable. ${linked?'A handler reference was detected; execution is not proven.':'Automatic event linkage not established.'} Managed externally. No files or commands changed.`;
}

/** Restore a user-reviewed pre-MillDeck handler; never infer its safety from its filename. */
export interface RestorePlan { backupPath: string; current: string; previous: string; }
const restoreTickets = new WeakMap<RestorePlan, {connector: unknown; uptime: number; snapshot: string}>();
export async function inspectHandlerRestore(backupPath: string): Promise<RestorePlan> {
 validateMacroPath(backupPath);
 if(backupPath.toLowerCase()===HANDLER_PATH.toLowerCase()) throw new Error('Choose the saved previous handler, not the active handler');
 const connector=useMachineStore().connector, model=await freshControllerModel();
 const current=await readFile(HANDLER_PATH), previous=await readFile(backupPath);
 assertSession(connector);
 if(current===null || previous===null || !previous.trim()) throw new Error('Both handlers must be readable and non-empty');
 if(normalize(previous)===normalize(handlerText) || previous.includes('mdFaultStopEnabled')) throw new Error('This is a MillDeck policy handler, not a previous independent handler');
 const plan={backupPath,current,previous};
 restoreTickets.set(plan,{connector,uptime:controllerUptime(model)!,snapshot:JSON.stringify(plan)});
 return plan;
}
export async function restorePreviousHandler(plan: RestorePlan, confirmed: boolean): Promise<string> {
 if(!confirmed || controllerRecoveryBusy.value || resetInProgress.value) throw new Error('Review the previous handler and confirm restoration');
 const ticket=restoreTickets.get(plan);
 if(!ticket || ticket.snapshot!==JSON.stringify(plan)) throw new Error('Restore plan missing or changed; inspect again');
 assertSession(ticket.connector);restoreTickets.delete(plan);controllerRecoveryBusy.value=true;
 try {
  const model=await freshControllerModel();assertSession(ticket.connector);
  if(controllerStatus(model)!=='idle' || controllerUptime(model)!<ticket.uptime) throw new Error('Restoration requires the same IDLE session');
  if(await readFile(HANDLER_PATH)!==plan.current || await readFile(plan.backupPath)!==plan.previous) throw new Error('Controller files changed; inspect again');
  const backup=`0:/sys/milldeck-before-restore-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16)}.g`;
  if(await readFile(backup,true)!==null) throw new Error('Backup already exists');
  await writeVerified(backup,plan.current);assertSession(ticket.connector);
  const check=await freshControllerModel();
  if(controllerStatus(check)!=='idle'||controllerUptime(check)!<ticket.uptime) throw new Error('Controller state changed; handler not restored');
  if(await readFile(HANDLER_PATH)!==plan.current) throw new Error('Handler changed; inspect again');
  emergencyPolicy.value={enabled:null,verified:false,message:'Restoration in progress; verify the active handler before use'};
  await writeVerified(HANDLER_PATH,plan.previous);assertSession(ticket.connector);
  emergencyPolicy.value={enabled:null,verified:false,message:'Previous handler restored and read back. Its behavior is operator-managed; no command was sent.'};
  return backup;
 } finally {controllerRecoveryBusy.value=false;}
}
