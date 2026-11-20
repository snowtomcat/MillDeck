import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(resolve(root, '.upstream/DuetWebControl-3.7.0/package.json'));
const ts = require('typescript');
const vue = require('vue');
const machine = {
  isConnected: true, isConnecting: false, isReconnecting: false, isDisconnecting: false,
  selectedMotionSystem: 0, printingFilePosition: 250,
  model: {
    state: { status: 'idle', displayMessage: 'Local fixture' },
    move: { axes: [{ letter: 'X', visible: true, homed: true, userPosition: null, machinePosition: 1 }], workplaceNumber: 0,
      currentMove: { requestedSpeed: 10 }, speedFactor: 0.5, motionSystems: [] },
    job: { file: { fileName: 'fixture.g', size: 1000 } },
    spindles: [{ state: 'stopped', current: 0 }], sensors: { probes: [] }, global: new Map(),
  },
  sendCode: async (...args) => { machine.calls.push(args); return machine.reply; },
  calls: [], reply: '',
};
globalThis.__dwccncTest = { vue, machine, cache: { plugins: { DWCCNC: {} } }, profile: null };
const overrides = new Map([
  ['vue', 'export const computed = globalThis.__dwccncTest.vue.computed; export const ref = globalThis.__dwccncTest.vue.ref; export const shallowRef = globalThis.__dwccncTest.vue.shallowRef; export const watch = globalThis.__dwccncTest.vue.watch; export const onMounted=()=>{}; export const onUnmounted=()=>{};'],
  ['@/stores/machine', 'export const useMachineStore = () => globalThis.__dwccncTest.machine;'],
  ['@/stores/cache', 'export const useCacheStore = () => globalThis.__dwccncTest.cache;'],
  ['@/stores/ui', 'export const useUiStore = () => ({logMessages: []});'],
  [resolve(root, 'plugin/lab/labState.ts'), 'export const LAB_MODE=false; export const labConnected={value:true}; export const selectedScenario={value:null}; export const useCncLab=()=>({});'],
  [resolve(root, 'plugin/infrastructure/logging/commandLogClient.ts'), 'export const persistCommandAudit=async()=>{};'],
  [resolve(root, 'plugin/composables/useCncSettings.ts'), 'export const useCncSettings=()=>({profile:{value:globalThis.__dwccncTest.profile}});'],
]);
const modules = new Map();
const dataUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
function loadUrl(path, scope = '') {
  const key = scope ? scope + ':' + path : path;
  if (modules.has(key)) return modules.get(key);
  const useRealSettings = scope && path === resolve(root, 'plugin/composables/useCncSettings.ts');
  const source = (useRealSettings ? undefined : overrides.get(path)) ?? readFileSync(path, 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const output = js.replace(/from\s+["']([^"']+)["']/g, (match, specifier) => {
    if (specifier.endsWith('?raw')) return 'from ' + JSON.stringify(dataUrl('export default ' + JSON.stringify(readFileSync(resolve(dirname(path), specifier.slice(0, -4)), 'utf8'))));
    const dependency = specifier.startsWith('.') ? resolve(dirname(path), specifier + '.ts') : specifier;
    return 'from ' + JSON.stringify(loadUrl(dependency, scope));
  });
  const url = dataUrl(output) + (scope ? '#' + scope : '');
  modules.set(key, url);
  return url;
}
const load = (relative, scope) => import(loadUrl(resolve(root, relative), scope));
const policy = await load('plugin/domain/actionPolicy.ts');
const feedback = await load('plugin/domain/modelFeedback.ts');
const faults = await load('plugin/domain/driverFault.ts');
const profiles = await load('plugin/domain/machineProfile.ts');
const diagnostics = await load('plugin/domain/diagnosticLog.ts');
test('diagnostic rolling history preserves event time, duplicate messages and bounds without mutating input', () => {
  const entry = { id: 1, timestamp: '2026-10-29T02:00:00.000Z', timeSource: 'event', kind: 'dwc', message: 'Request timed out', visibility: 'visible', online: true, monotonicMs: 100 };
  const original = [entry];
  const result = diagnostics.appendDiagnostic(original, {...entry,id:2},2);
  assert.equal(original.length,1); assert.equal(result.length,2);
  assert.equal(result[0].timestamp,entry.timestamp); assert.equal(result[1].message,entry.message);
  const bounded=diagnostics.appendDiagnostic(result,{...entry,id:3},2);
  assert.deepEqual(bounded.map(row=>row.id),[2,3]);
});
test('diagnostic exports redact common credential forms and bound message length', () => {
  for (const value of ['password=secret123&x=1', 'apiKey: "secret123"', 'Authorization: Bearer secret123', '"token":"secret123"','sessionKey=secret123']) {
    const redacted=diagnostics.redactDiagnostic(value);
    assert(!redacted.includes('secret123')); assert(redacted.includes('[REDACTED]'));
  }
  assert.equal(diagnostics.redactDiagnostic('x'.repeat(2000)).length,1200);
});
const { createManualRecovery } = await load('plugin/domain/manualRecovery.ts');
const viewerInput = await load('plugin/domain/viewerInput.ts');
const viewerFile = await load('plugin/domain/viewerFile.ts');

test('local viewer file read handles success, unreadable files, aborts and stalled reads', async () => {
  const previous = globalThis.FileReader;
  let mode = 'success';
  let aborted = false;
  globalThis.FileReader = class {
    static LOADING = 1;
    readyState = 0;
    result = null;
    error = null;
    readAsText() {
      this.readyState = 1;
      if (mode === 'throw') throw new Error('unavailable file');
      if (mode === 'stall') return;
      queueMicrotask(() => {
        this.readyState = 2;
        if (mode === 'error') { this.error = {name: 'NotReadableError'}; this.onerror?.(); }
        else if (mode === 'abort') this.onabort?.();
        else { this.result = 'G21\nG1 X1'; this.onload?.(); }
      });
    }
    abort() { aborted = true; this.readyState = 2; this.onabort?.(); }
  };
  try {
    assert.equal(await viewerFile.readViewerFile({}), 'G21\nG1 X1');
    mode = 'error'; await assert.rejects(viewerFile.readViewerFile({}), /NotReadableError/);
    mode = 'abort'; await assert.rejects(viewerFile.readViewerFile({}), /cancelled/);
    mode = 'throw'; await assert.rejects(viewerFile.readViewerFile({}), /Check file read permissions/);
    mode = 'stall'; await assert.rejects(viewerFile.readViewerFile({}, 5), /timed out/);
    assert.equal(aborted, true);
  } finally { globalThis.FileReader = previous; }
});
const { sourcePage } = await load('plugin/domain/viewerSource.ts');
const { CNC_VIEWER_REFERENCE } = await load('plugin/domain/viewerReference.ts');

test('source pagination preserves CRLF, Unicode and source line numbering with bounded rows', () => {
  const text = '; ÐŸÑ€Ð¸Ð¼ÐµÑ€\r\nG21\r\n\r\nG1 X10\r\n';
  assert.deepEqual(sourcePage(text, 0, 2), { page: 0, pages: 2, count: 4, rows: [{number:1,text:'; ÐŸÑ€Ð¸Ð¼ÐµÑ€'},{number:2,text:'G21'}] });
  assert.deepEqual(sourcePage(text, 99, 2).rows, [{number:3,text:''},{number:4,text:'G1 X10'}]);
  assert.equal(sourcePage('G21\rG90\rG1 X1', 0).count, 3);
  for (const [page,size] of [[-1,40],[NaN,40],[0,0],[0,101]]) assert.throws(() => sourcePage(text,page,size));
  assert.equal(sourcePage('G1 X1\n'.repeat(5000),20).rows.length,40);
});

test('public synthetic viewer fixtures are admitted without machine side effects', () => {
  assert.equal(CNC_VIEWER_REFERENCE,readFileSync(resolve(root,'fixtures/gcode/viewer-reference-mm.g'),'utf8').replace(/\r\n/g,'\n'));
  for (const name of ['viewer-reference-mm.g','viewer-modal-mm.g','viewer-inch.g','viewer-complex-mm.g']) {
    const text = readFileSync(resolve(root,'fixtures/gcode',name),'utf8');
    viewerInput.validateViewerFile(name, Buffer.byteLength(text));
    viewerInput.validateViewerText(text);
    assert.doesNotMatch(text.replace(/;[^\r\n]*/g,''), /\b(?:M[34]|G28|G38|T\d|M98)\b/i);
  }
});

test('local viewer rejects binary, empty, oversized and non-G-code inputs', () => {
  for (const [name,size] of [['program.exe',100],['empty.nc',0],['large.g',viewerInput.MAX_VIEWER_BYTES+1],['bad.nc',NaN]]) {
    assert.throws(() => viewerInput.validateViewerFile(name,size));
  }
  for (const text of ['', 'G1 X1\0', '<html>not a toolpath</html>']) assert.throws(() => viewerInput.validateViewerText(text));
  viewerInput.validateViewerFile('CAM-output.NC',200);
  viewerInput.validateViewerText('G21\nG90\nG1 X10 Y5 F100');
  viewerInput.validateViewerText(viewerInput.CNC_VIEWER_DEMO);
});

const recoverySample = (overrides = {}) => ({ session:'boot-a', sequence:1, fresh:true, idle:true, spindleStopped:true,
  physicalClear:false, latchClear:false, rehome:true, homed:true, operation:0, outcome:'none', ...overrides });
function pendingRecovery() {
  const workflow = createManualRecovery(1000), sample = recoverySample();
  workflow.requestReset(sample, 0); const operation = workflow.confirmReset(sample, 1);
  return { workflow, sample, operation };
}
test('manual reset requires confirmation and correlated start; reset retains rehome', () => {
  const w = createManualRecovery();
  assert.throws(() => w.confirmReset(recoverySample(), 0));
  const { workflow, operation } = pendingRecovery();
  workflow.observe(recoverySample({sequence:2, operation, outcome:'success', physicalClear:true, latchClear:true}), 2);
  assert.equal(workflow.phase, 'RESET PENDING');
  workflow.observe(recoverySample({sequence:3, operation, outcome:'started'}), 3);
  workflow.observe(recoverySample({sequence:4, operation, outcome:'success', physicalClear:true, latchClear:true}), 4);
  assert.equal(workflow.phase, 'HOME REQUIRED');
  const home = workflow.requestHome(recoverySample({sequence:4, operation, physicalClear:true, latchClear:true}), 5);
  workflow.observe(recoverySample({sequence:5, operation:home, outcome:'started', physicalClear:true, latchClear:true}), 6);
  workflow.observe(recoverySample({sequence:6, operation:home, outcome:'success', physicalClear:true, latchClear:true, rehome:false}), 7);
  assert.equal(workflow.phase, 'VERIFIED');
  workflow.observe(recoverySample({sequence:7, operation:home, physicalClear:false}), 8);
  assert.equal(workflow.phase, 'ABORTED');
});
test('recovery rejects stale, changed session, rollback, failed operation and timeout', () => {
  for (const [change, now] of [[{fresh:false},2],[{session:'boot-b'},2],[{sequence:0},2],[{sequence:2,operation:9},2],[{sequence:2,outcome:'failed'},2],[{},1001]]) {
    const {workflow,operation} = pendingRecovery();
    workflow.observe(recoverySample({operation,...change}),now);
    assert.equal(workflow.phase,'ABORTED');
  }
});
test('reset cannot certify partial paired readback or clear position requirement', () => {
  for (const change of [{physicalClear:false},{latchClear:false},{rehome:false}]) {
    const {workflow,operation} = pendingRecovery();
    workflow.observe(recoverySample({sequence:2,operation,outcome:'started'}),2);
    workflow.observe(recoverySample({sequence:3,operation,outcome:'success',physicalClear:true,latchClear:true,...change}),3);
    assert.equal(workflow.phase,'ABORTED');
  }
});
test('manual recovery entry requires fresh idle feedback and stopped spindle', () => {
  for (const change of [{fresh:false},{idle:false},{spindleStopped:false},{session:''},{sequence:NaN}])
    assert.throws(() => createManualRecovery().requestReset(recoverySample(change),0));
});
test('homing success requires new start, clear drivers, homed and cleared rehome', () => {
  for (const change of [{homed:false},{rehome:true},{physicalClear:false},{latchClear:false}]) {
    const {workflow,operation} = pendingRecovery();
    workflow.observe(recoverySample({sequence:2,operation,outcome:'started'}),2);
    const clear = {physicalClear:true,latchClear:true};
    workflow.observe(recoverySample({sequence:3,operation,outcome:'success',...clear}),3);
    const home = workflow.requestHome(recoverySample({sequence:3,operation,...clear}),4);
    workflow.observe(recoverySample({sequence:4,operation:home,outcome:'started',...clear}),5);
    workflow.observe(recoverySample({sequence:5,operation:home,outcome:'success',...clear,rehome:false,...change}),6);
    assert.equal(workflow.phase,'ABORTED');
  }
  const {workflow,operation} = pendingRecovery();
  workflow.observe(recoverySample({sequence:2,operation,outcome:'started'}),2);
  workflow.observe(recoverySample({sequence:3,operation}),1);
  assert.equal(workflow.phase,'ABORTED');
});
test('synthetic recovery only commits readback after separate producer start/completion samples', async () => {
  const { createMockRecovery } = await load('plugin/lab/mockRecovery.ts');
  const { LAB_SCENARIOS } = await load('plugin/lab/scenarios.ts');
  const scenario = structuredClone(LAB_SCENARIOS.find(item => item.id === 'drivers-fault'));
  const fixture = scenario.driverFaultFixture, globals = fixture.model.global;
  const advance = () => globals.set(fixture.settings.heartbeatGlobal,globals.get(fixture.settings.heartbeatGlobal)+1);
  const w = createMockRecovery(scenario);
  w.poll(); advance(); w.poll(); w.control('request'); w.control('confirm');
  assert.equal(w.workflow.phase,'RESET PENDING');
  assert.match(w.control('success'),/Wait for an observed/);
  assert.equal(fixture.model.boards[0].drivers[1].status,1);
  advance(); w.poll(); w.control('success');
  assert.equal(fixture.model.boards[0].drivers[1].status,1);
  advance(); w.poll(); assert.equal(w.workflow.phase,'HOME REQUIRED');
  assert.equal(globals.get('needsHome'),true);
  w.control('home'); advance(); w.poll(); w.control('success');
  assert.equal(globals.get('needsHome'),true);
  advance(); w.poll(); assert.equal(w.workflow.phase,'VERIFIED');
  assert.equal(globals.get('needsHome'),false);
  w.control('request'); w.control('confirm'); advance(); w.poll(); w.control('success');
  w.invalidate(); advance(); w.poll();
  assert.equal(w.workflow.phase,'ABORTED'); assert.equal(globals.get('needsHome'),true);
});
globalThis.__dwccncTest.profile = profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);
const adapter = await load('plugin/infrastructure/dwc/commandAdapter.ts');
const { useCncMachineState } = await load('plugin/composables/useCncMachineState.ts');

test('empty, unknown, null, disconnected and unlisted statuses deny actions', () => {
  const snapshot = { connected: true, status: 'idle', homedAxes: ['X'], jobLoaded: true };
  for (const [statuses, status] of [[[], 'idle'], [[], 'halted'], [['unknown'], null], [['future'], 'future'], [['idle'], 'halted']]) {
    assert.equal(policy.evaluateActionAvailability(true, { allowedStatuses: statuses, requiredHomedAxes: [], requiresJob: false }, { ...snapshot, status }).available, false);
  }
  assert.equal(policy.evaluateActionAvailability(true, policy.FEED_OVERRIDE_POLICY, { ...snapshot, connected: false }).available, false);
});
test('homing, loaded job and normalized firmware states are enforced', () => {
  const p = { allowedStatuses: ['changingTool'], requiredHomedAxes: ['X'], requiresJob: true };
  const s = { connected: true, status: 'CHANGING TOOL', homedAxes: ['x'], jobLoaded: true };
  assert.equal(policy.evaluateActionAvailability(true, p, s).available, true);
  assert.equal(policy.evaluateActionAvailability(true, p, { ...s, homedAxes: [] }).available, false);
  assert.equal(policy.evaluateActionAvailability(true, p, { ...s, jobLoaded: false }).available, false);
});
test('old profile migration preserves commands and explicit empty deny policy', () => {
  const upgraded = profiles.normalizeProfile({ schemaVersion: 1, actions: { 'home.x': { value: 'M98 P"fixture.g"', policy: { allowedStatuses: [] } } } });
  assert.equal(upgraded.schemaVersion, 5);
  assert.equal(upgraded.driverFaults.enabled, false);
  assert.equal(upgraded.actions['home.x'].value, 'M98 P"fixture.g"');
  assert.deepEqual(upgraded.actions['home.x'].policy.allowedStatuses, []);
  assert.deepEqual(upgraded.actions['job.start'].policy.allowedStatuses, ['idle', 'paused']);
  assert.equal(profiles.normalizeProfile(null).logging.enabled, false);
});

const faultSettings = { enabled: true, freshGlobal: 'valid', heartbeatGlobal: 'beat', maxAgeMs:3000, axes: [{ axis: 'Y', rehomeGlobal: 'home', drivers: [
  { board: 0, driver: 0, latchedGlobal: 'a' }, { board: 0, driver: 1, latchedGlobal: 'b' },
] }] };
function faultModel(statuses = [0, 0], latch = false, rehome = false, valid = true) {
  return { boards: [{ drivers: statuses.map(status => ({ status })) }], global: new Map([['valid', valid], ['beat',1], ['a', false], ['b', latch], ['home', rehome]]) };
}
function readFault(settings, model, connected) {
  faults.readDriverFaults(settings,model,connected);
  if (model.global instanceof Map) model.global.set('beat',Number(model.global.get('beat') ?? 0)+1);
  return faults.readDriverFaults(settings,model,connected);
}
test('heartbeat requires observed advance and expires retained healthy readings at TTL', () => {
  const model = faultModel();
  const read = now => faults.readDriverFaults(faultSettings,model,true,now);
  assert.match(faults.faultAdmission(read(0)),/Waiting/);
  assert.match(faults.faultAdmission(read(100)),/Waiting/);
  model.global.set('beat',2); assert.equal(faults.faultAdmission(read(200)),null);
  assert.equal(faults.faultAdmission(read(3199)),null);
  assert.match(faults.faultAdmission(read(3200)),/STALE/);
  model.global.set('beat',3); assert.match(faults.faultAdmission(read(4000)),/Waiting/);
  model.global.set('beat',4); assert.equal(faults.faultAdmission(read(4050)),null);
  model.global.set('beat',1); assert.match(faults.faultAdmission(read(4100)),/Waiting/);
  model.global.set('beat',2); assert.equal(faults.faultAdmission(read(4200)),null);
  faults.readDriverFaults(faultSettings,model,false,4250);
  assert.match(faults.faultAdmission(read(4300)),/Waiting/);
  model.global.set('beat',3); assert.equal(faults.faultAdmission(read(4400)),null);
  assert.match(faults.faultAdmission(read(4399)),/Waiting/);
});
test('paired fault, retained latch, reset and rehome are separate states', () => {
  for (const statuses of [[1, 0], [0, 1]]) {
    const state = readFault(faultSettings, faultModel(statuses), true);
    assert.equal(state.axes[0].physical, 'FAULT'); assert.equal(state.axes[0].position, 'REHOME');
    assert.match(faults.faultAdmission(state), /driver FAULT/);
  }
  const latched = readFault(faultSettings, faultModel([0,0], true, true), true);
  assert.equal(latched.axes[0].physical, 'OK'); assert.match(faults.faultAdmission(latched, 'homing'), /latch ACTIVE/);
  const reset = readFault(faultSettings, faultModel([0,0], false, true), true);
  assert.match(faults.faultAdmission(reset), /re-homing required/);
  assert.equal(faults.faultAdmission(reset, 'homing'), null);
  const ready = readFault(faultSettings, faultModel(), true);
  assert.equal(faults.faultAdmission(ready), null);
});
test('missing, malformed, disconnected and invalid samples cannot become healthy', () => {
  for (const [model, connected] of [[faultModel([0,null]),true], [faultModel([0,-1]),true], [faultModel([0,NaN]),true],
    [faultModel([0,0],null,false),true], [faultModel([0,0],false,null),true], [faultModel([0,0],false,false,false),true], [faultModel(),false]]) {
    const state = readFault(faultSettings, model, connected);
    assert.notEqual(faults.faultAdmission(state), null);
  }
  assert.notEqual(faults.faultAdmission(readFault({...faultSettings,axes:[]},faultModel(),true)),null);
});
test('recovery exceptions cannot be injected through profile JSON; stop remains available', () => {
  const profile = profiles.normalizeProfile({actions:{'job.start':{policy:{recoveryMode:'stop'}}}});
  assert.equal(profile.actions['job.start'].policy.recoveryMode, undefined);
  const snapshot = {connected:true,status:'processing',homedAxes:['Y'],jobLoaded:true,
    driverFaults:readFault(faultSettings,faultModel([0,1],true,true),true)};
  assert.equal(policy.evaluateActionAvailability(true,profile.actions['job.pause'].policy,snapshot).available,true);
  assert.equal(policy.evaluateActionAvailability(true,{allowedStatuses:['processing'],requiredHomedAxes:[],requiresJob:false},snapshot).available,false);
});

test('profile admission rejects future schemas, malformed axes and incomplete driver coverage', () => {
  for (const input of [[], 'profile', 0, {schemaVersion:99}, {schemaVersion:'4'}, {schemaVersion:NaN}, {axes:{X:'false'}},
    {driverFaults:faultSettings}, {driverFaults:{...faultSettings,enabled:'false'}}, {driverFaults:{...faultSettings,axes:[null]}}]) {
    assert.throws(() => profiles.normalizeProfile(input));
  }
  const valid = profiles.normalizeProfile({schemaVersion:3,axes:{X:false,Y:true,Z:false,A:false},driverFaults:faultSettings});
  assert.equal(valid.schemaVersion,5); assert.equal(valid.driverFaults.axes.length,1);
  assert.deepEqual(profiles.normalizeProfile(valid),valid);
});
test('duplicate axes/drivers, invalid indexes and aliased globals cannot produce healthy feedback', () => {
  const axis = faultSettings.axes[0];
  const invalid = [
    {...faultSettings,axes:[axis,axis]},
    {...faultSettings,axes:[{...axis,drivers:[axis.drivers[0],axis.drivers[0]]}]},
    {...faultSettings,axes:[{...axis,axis:'B'}]},
    {...faultSettings,axes:[{...axis,rehomeGlobal:'valid'}]},
    {...faultSettings,axes:[{...axis,drivers:[{...axis.drivers[0],board:-1}]}]},
    {...faultSettings,axes:[{...axis,drivers:[{...axis.drivers[0],driver:0.5}]}]},
    {...faultSettings,axes:[{...axis,drivers:[{...axis.drivers[0],latchedGlobal:'valid'}]}]},
  ];
  for (const settings of invalid) {
    assert.throws(() => profiles.normalizeProfile({axes:{X:false,Y:true,Z:false,A:false},driverFaults:settings}));
    assert.notEqual(faults.faultAdmission(readFault(settings,faultModel(),true)),null);
  }
});
test('gateway and selectors both reject configured faults even with homed OM axes', async () => {
  machine.model.boards = [{drivers:[{status:1},{status:0}]}];
  machine.model.global = faultModel([1,0],true,true).global;
  readFault(faultSettings,machine.model,true);
  const supplied = {axes:{X:false,Y:true,Z:false,A:false},driverFaults:faultSettings};
  globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile = supplied;
  globalThis.__dwccncTest.profile = profiles.normalizeProfile(supplied);
  const action = globalThis.__dwccncTest.profile.actions['zero.y'];
  const before = machine.calls.length;
  await assert.rejects(adapter.sendConfiguredAction(action,'Start'),/driver FAULT/);
  await assert.rejects(adapter.sendCncCode('G1 X1','Jog',{allowedStatuses:['idle'],requiredHomedAxes:['X'],requiresJob:false}),/driver FAULT/);
  assert.equal(machine.calls.length,before);
  const state = useCncMachineState();
  assert.equal(state.driverFaults.value.axes[0].physical,'FAULT');
  assert.equal(policy.evaluateActionAvailability(true,action.policy,state.availabilitySnapshot.value).available,false);
  globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile = {};
  globalThis.__dwccncTest.profile = profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);
  machine.model.global = new Map();
});
test('gateway refuses stale heartbeat without relying on disabled UI buttons', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,'performance');
  let clock=100;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>clock}});
  try {
    const supplied={axes:{X:false,Y:true,Z:false,A:false},driverFaults:faultSettings};
    machine.model.global=faultModel().global; machine.model.boards=[{drivers:[{status:0},{status:0}]}];
    globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile=supplied;
    globalThis.__dwccncTest.profile=profiles.normalizeProfile(supplied);
    faults.readDriverFaults(faultSettings,machine.model,true);
    clock=110; machine.model.global.set('beat',2);
    assert.equal(faults.faultAdmission(faults.readDriverFaults(faultSettings,machine.model,true)),null);
    clock=3110;
    const before=machine.calls.length;
    await assert.rejects(adapter.sendConfiguredAction(globalThis.__dwccncTest.profile.actions['zero.y'],'Zero Y'),/STALE/);
    assert.equal(machine.calls.length,before);
    assert.match(useCncMachineState().driverFaults.value.reason,/STALE/);
  } finally {
    Object.defineProperty(globalThis,'performance',descriptor);
    globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile={};
    globalThis.__dwccncTest.profile=profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);
    machine.model.global=new Map();
  }
});
test('Map globals and null/nonfinite/invalid Boolean readings stay unknown', () => {
  assert.equal(feedback.globalValue({global:new Map([['rpm',12000]])}, 'rpm'), 12000);
  for (const value of [null, undefined, NaN, Infinity, '0']) assert.equal(feedback.numeric(value), null);
  for (const value of [null, undefined, NaN, Infinity, 'false', 512]) assert.equal(feedback.boolean(value), null);
  assert.equal(feedback.boolean(0), false); assert.equal(feedback.boolean(1), true);
  const reading = { connected: true, running: false, actualRpm: 0, fault: 0 };
  assert.equal(feedback.vfdState(reading), 'STOPPED');
  for (const key of Object.keys(reading)) assert.equal(feedback.vfdState({...reading,[key]:null}), 'UNKNOWN');
  assert.equal(feedback.vfdState({...reading,connected:false}), 'COMM FAULT');
  assert.equal(feedback.vfdState({...reading,fault:512}), 'FAULT');
});
test('progress rejects unavailable size/position and clips valid progress', () => {
  assert.equal(feedback.jobProgress(null,100), null); assert.equal(feedback.jobProgress(1,0), null);
  assert.equal(feedback.jobProgress(25,100),25); assert.equal(feedback.jobProgress(101,100),100);
});
test('gateway rechecks policy and reconnection; Error replies reject', async () => {
  const action = profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE).actions['home.x'];
  action.policy.allowedStatuses=[];
  await assert.rejects(adapter.sendConfiguredAction(action,'Home X'));
  assert.equal(machine.calls.length,0);
  action.policy.allowedStatuses=['idle']; machine.isReconnecting=true;
  await assert.rejects(adapter.sendConfiguredAction(action,'Home X')); machine.isReconnecting=false;
  action.policy.requiredHomedAxes=['X'];
  globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile={axes:{X:false}};
  await assert.rejects(adapter.sendConfiguredAction(action,'Home X'),/Home X before/);
  globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile={};
  machine.reply='Error: fixture rejected';
  await assert.rejects(adapter.sendConfiguredAction(action,'Home X'), /fixture rejected/);
  machine.reply=''; assert.equal(await adapter.sendConfiguredAction(action,'Home X'),'');
  assert.deepEqual(machine.calls.at(-1),['G28 X',false,true]);
});
test('UI consumes a rejected command and exposes a visible failure', async () => {
  assert.equal(await adapter.submitCncCode('G28 X','Home X',{allowedStatuses:[],requiredHomedAxes:[],requiresJob:false}),false);
  assert.equal(adapter.commandFeedback.value.failed,true);
  assert.match(adapter.commandFeedback.value.message,/Unavailable/);
});
test('live selectors expose feed/progress and invalidate readings on reconnect', () => {
  const state=useCncMachineState();
  assert.deepEqual(state.feed.value,{programMmMin:600,overridePercent:50});
  assert.equal(state.job.value.progress,25); assert.equal(state.axes.value[0].workPosition,null);
  machine.isReconnecting=true;
  // The fake machine is plain; instantiate again to avoid cached computed values in this fixture.
  const disconnected=useCncMachineState();
  assert.equal(disconnected.connected.value,false);
  assert.equal(disconnected.spindle.value.state,'UNKNOWN');
  assert.deepEqual(disconnected.feed.value,{programMmMin:null,overridePercent:null});
  assert.equal(disconnected.job.value.fileName,null);
  machine.isReconnecting=false;
});

test('live status context rejects missing or ambiguous channels and separates requested RPM from feedback', () => {
  const original=machine.model;
  const channel={active:true,currentFile:'fixture.g',motionSystem:0,inMacro:false,axesRelative:false,distanceUnit:'mm',name:'File'};
  const context=(inputs,extra={})=>{
    machine.model={...original,inputs,state:{...original.state,currentTool:2},spindles:[{state:'forward',active:12000,current:11999}],...extra};
    return useCncMachineState().statusContext.value;
  };
  try {
    assert.equal(context(undefined).mode,'UNKNOWN');
    assert.equal(context([null]).units,'UNKNOWN');
    assert.equal(context([channel,channel]).mode,'UNKNOWN');
    for (const change of [{active:false},{inMacro:true},{motionSystem:1},{currentFile:null}]) assert.equal(context([{...channel,...change}]).mode,'UNKNOWN');
    const known=context([channel]); assert.equal(known.mode,'ABS');assert.equal(known.units,'mm');assert.equal(known.tool,2);
    assert.equal(known.spindleCommand,12000);assert.equal(known.spindleActual,null);
    const inch=context([{...channel,axesRelative:true,distanceUnit:'in'}]);assert.equal(inch.mode,'INC');assert.equal(inch.units,'inch');
    assert.equal(context([channel],{state:{status:'idle',currentTool:null}}).tool,null);
    machine.isReconnecting=true;const offline=context([channel]);assert.equal(offline.mode,'UNKNOWN');assert.equal(offline.tool,null);assert.equal(offline.spindleCommand,null);
  } finally {machine.model=original;machine.isReconnecting=false;}
});

test('VFD actual status follows reactive global RPM independently of the commanded spindle', () => {
  const originalModel=machine.model, originalProfile=globalThis.__dwccncTest.profile;
  const originalReconnect=machine.isReconnecting;
  try {
    globalThis.__dwccncTest.profile=vue.reactive(profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE));
    const profile=globalThis.__dwccncTest.profile;
    profile.vfdFeedback.enabled=true;
    machine.model=vue.reactive({...originalModel,spindles:[{state:'stopped',active:0,current:0}],
      global:new Map([['vfdConnected',true],['vfdRunning',false],['vfdActualRpm',0],['vfdTargetRpm',8004],['vfdFault',0]])});
    const state=useCncMachineState();
    assert.equal(state.statusContext.value.spindleActual,0);
    machine.model.global.set('vfdRunning',true);
    machine.model.global.set('vfdActualRpm',8010);
    assert.equal(state.statusContext.value.spindleActual,8010);
    assert.equal(state.statusContext.value.spindleCommand,0);
    assert.equal(state.spindle.value.state,'RUNNING');
    machine.model.global.set('vfdActualRpm',12000);
    assert.equal(state.statusContext.value.spindleActual,12000);
    machine.model.global.set('vfdConnected',false);
    assert.equal(state.statusContext.value.spindleActual,null);
    machine.model.global.set('vfdConnected',true);
    profile.vfdFeedback.actualRpmGlobal='missingRpm';
    assert.equal(state.statusContext.value.spindleActual,null);
    profile.vfdFeedback.actualRpmGlobal='vfdActualRpm';
    assert.equal(state.statusContext.value.spindleActual,12000);
    profile.vfdFeedback.enabled=false;
    assert.equal(state.statusContext.value.spindleActual,null);
    profile.vfdFeedback.enabled=true;
    machine.isReconnecting=true;
    assert.equal(useCncMachineState().statusContext.value.spindleActual,null);
  } finally {machine.model=originalModel;globalThis.__dwccncTest.profile=originalProfile;machine.isReconnecting=originalReconnect;}
});

test('numeric admission rejects coercion, nonfinite values, reversed limits and unsafe jog formatting', () => {
  const invalid = [
    new Map(),new Date(), {jog:{xyFeed:1e-8}}, {jog:{xyFeed:'300'}}, {jog:{xyFeed:NaN}}, {jog:{zFeed:Infinity}},
    {jog:{aFeedMin:-1}}, {jog:{xyFeedMin:7000}}, {jog:{xyFeedMax:299}},
    {jog:{zFeedStep:0}}, {jog:{xyBaseStep:0.00001}}, {jog:{aBaseStep:1e20,multipliers:[100]}},
    {jog:{multipliers:[]}}, {jog:{multipliers:[1,1]}}, {jog:{multipliers:[-1]}},
    {spindleOverride:{minRpm:25000}}, {spindleOverride:{stepRpm:0}},
    {probes:{wiredIndex:0.5}}, {probes:{wirelessIndex:-1}}, {probes:{primary:'automatic'}},
    {logging:{timeoutMs:0}}, {logging:{endpoint:'file:///private'}},
    {logging:{endpoint:'https://user:password@invalid.test/log'}}, {logging:{endpoint:'https://invalid.test/log#key'}},
    {jog:null}, {actions:[]}, {logging:{enabled:'false'}}, {profileName:''},
  ];
  for (const value of invalid) assert.throws(() => profiles.normalizeProfile(value),undefined,JSON.stringify(value));
  const valid=profiles.normalizeProfile({jog:{xyFeed:200,xyFeedMin:200,xyFeedMax:200,multipliers:[1,2.5]},spindleOverride:{minRpm:0,maxRpm:24000},logging:{enabled:false,timeoutMs:100}});
  assert.deepEqual(profiles.normalizeProfile(valid),valid);
});

test('command, preset and policy admission rejects malformed imports before substitution', () => {
  const invalid=[
    {actions:{'home.q':{}}}, {actions:{'home.x':{enabled:'true'}}},
    {actions:{'home.x':{mode:'shell'}}}, {actions:{'home.x':{value:''}}},
    {actions:{'home.x':{mode:'macro',value:'0:/macro.g\nM3'}}},
    {actions:{'home.x':{mode:'macro',value:'0:/"macro.g'}}},
    {actions:{'home.x':{value:'G1 X{distance}'}}}, {actions:{'home.x':{value:'G1 X1\u0000'}}},
    {actions:{'home.x':{policy:{allowedStatuses:['any']}}}},
    {actions:{'home.x':{policy:{requiredHomedAxes:['B']}}}},
    {actions:{'home.x':{policy:{requiresJob:1}}}},
    {spindleOverride:{value:'M3 S{speed}'}}, {spindleOverride:{value:'M3'}},
    {spindlePresets:[{id:'p',label:'P',rpm:NaN,enabled:true,mode:'gcode',value:'M3'}]},
    {spindlePresets:[{id:'p',label:'P',rpm:1e-8,enabled:true,mode:'gcode',value:'M3'}]},
    {spindlePresets:[{id:'p',label:'P',rpm:1000,enabled:true,mode:'gcode',value:'M3'},{id:'p',label:'P2',rpm:2000,enabled:true,mode:'gcode',value:'M3'}]},
    {spindlePresets:[{rpm:1000}]},
  ];
  for(const value of invalid) assert.throws(()=>profiles.normalizeProfile(value),undefined,JSON.stringify(value));
  assert.equal(profiles.resolveActionCode({mode:'gcode',value:'M120\nG91\nM121'}),'M120\nG91\nM121');
  assert.equal(profiles.resolveActionCode({mode:'macro',value:'0:/macros/Fixture Home.g'}),'M98 P"0:/macros/Fixture Home.g"');
  for(const rpm of [NaN,Infinity,-1,24001]) assert.throws(()=>profiles.resolveSpindleOverrideCode(profiles.DEFAULT_CNC_PROFILE.spindleOverride,rpm));
  assert.equal(profiles.resolveSpindleOverrideCode(profiles.DEFAULT_CNC_PROFILE.spindleOverride,12000),'M3 S12000');
  profiles.normalizeProfile(JSON.parse(readFileSync(resolve(root,'docs/local-machine-profile.example.json'),'utf8')));
});

test('mock producer failures, missed observation, reconnect and restart gate real command dispatch', async () => {
  const {createMockProducer}=await load('plugin/lab/mockProducer.ts');
  const originalModel=machine.model, originalProfile=globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile;
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'performance'); let now=0;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>now}});
  const model=faultModel(); model.state={status:'idle'};model.move={axes:[{letter:'Y',visible:true,homed:true}],workplaceNumber:0};model.job={file:{fileName:'fixture.g'}};
  const fixture={settings:faultSettings,model};const producer=createMockProducer(fixture);
  machine.model=model;
  const configured=profiles.normalizeProfile({axes:{X:false,Y:true,Z:false,A:false},driverFaults:faultSettings});
  globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile=configured;
  const command=configured.actions['zero.y'];
  const gate=()=>{machine.isConnected=fixture.transportConnected!==false;return adapter.sendConfiguredAction(command,'Producer test');};
  const blocked=async pattern=>{const count=machine.calls.length;await assert.rejects(gate(),pattern);assert.equal(machine.calls.length,count);};
  try {
    await blocked(/Waiting/);now=500;producer.tick();await gate();
    producer.control('fail');await blocked(/invalid/);producer.control('resume');await blocked(/Waiting/);
    now=1000;producer.tick();await gate();
    producer.control('freeze');now=4000;await blocked(/STALE/);
    producer.control('resume');producer.tick();await blocked(/Waiting/);now=4500;producer.tick();await gate();
    producer.control('disconnect');await blocked(/disconnected/);
    producer.control('reconnect');await blocked(/Waiting/);producer.control('resume');now=5000;producer.tick();await gate();
    producer.control('restart');await blocked(/Waiting/);producer.control('resume');now=5500;producer.tick();await gate();
    // Simulate an observer absent across TTL while the producer continued updating.
    now=9000;producer.tick();await blocked(/Waiting/);now=9500;producer.tick();await gate();
    model.global.set('latchB',true); // Preserve an event independently of heartbeat.
    // faultModel uses 'b' as the second latch global.
    model.global.set(faultSettings.axes[0].drivers[1].latchedGlobal,true);
    producer.control('restart');await blocked(/Waiting/);producer.control('resume');now=10000;producer.tick();await blocked(/latch/);
    assert.equal(model.global.get(faultSettings.axes[0].drivers[1].latchedGlobal),true);
    model.global.set('beat',Number.MAX_SAFE_INTEGER);producer.tick();await blocked(/invalid/);
  } finally {
    machine.model=originalModel;machine.isConnected=true;
    globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile=originalProfile;
    Object.defineProperty(globalThis,'performance',descriptor);
  }
});

test('invalid cached profile renders blocked defaults and rejected save never replaces source', async () => {
  const path=resolve(root,'plugin/composables/useCncSettings.ts');
  overrides.delete(path);modules.delete(path);
  const cache=globalThis.__dwccncTest.cache;
  const original=cache.plugins.DWCCNC.machineProfile;
  cache.registerPluginData=()=>{};let writes=0,saves=0;
  cache.setPluginData=(id,key,value)=>{writes++;cache.plugins[id][key]=value;};cache.save=async()=>{saves++;};
  const source=vue.reactive({jog:{xyFeed:NaN}});cache.plugins.DWCCNC=vue.reactive({machineProfile:source});
  try {
    const {useCncSettings}=await load('plugin/composables/useCncSettings.ts');const settings=useCncSettings();
    assert.match(settings.profileError.value,/xyFeed/);
    assert.equal(settings.profile.value.jog.enabled,false);
    assert.equal(Object.values(settings.profile.value.actions).some(action=>action.enabled),false);
    await assert.rejects(settings.saveProfile(source));assert.equal(writes,0);assert.equal(saves,0);
    assert.equal(cache.plugins.DWCCNC.machineProfile,source);
    const count=machine.calls.length;await assert.rejects(adapter.sendConfiguredAction(profiles.DEFAULT_CNC_PROFILE.actions['home.x'],'Rejected profile'));
    assert.equal(machine.calls.length,count);
    await settings.saveProfile(profiles.DEFAULT_CNC_PROFILE);assert.equal(settings.profileError.value,null);assert.equal(writes,1);assert.equal(saves,1);
  } finally {cache.plugins.DWCCNC={machineProfile:original};}
});

const trust = await load('plugin/domain/positionTrust.ts');
test('position trust requires unique homed XYZ and healthy fresh feedback', () => {
  const axes = ['X','Y','Z'].map(letter => ({letter,homed:true}));
  const healthy = {enabled:true,axes:axes.map(({letter})=>({axis:letter,physical:'OK',latched:false,position:'TRUSTED'}))};
  assert.equal(trust.positionTrust(true,axes,healthy),'TRUSTED');
  for (const feedback of [{enabled:false,axes:[]},{...healthy,reason:'STALE'}, {...healthy,axes:healthy.axes.slice(1)}, {...healthy,axes:[...healthy.axes,healthy.axes[0]]}])
    assert.equal(trust.positionTrust(true,axes,feedback),'UNKNOWN');
  assert.equal(trust.positionTrust(false,axes,healthy),'UNKNOWN');
  assert.equal(trust.positionTrust(true,[axes[0],axes[0],axes[2]],healthy),'UNKNOWN');
  assert.equal(trust.positionTrust(true,axes.map(a=>({...a,homed:false})),healthy),'REHOME');
  for (const change of [{physical:'FAULT'},{latched:true},{position:'REHOME'}]) {
    const feedback={...healthy,axes:healthy.axes.map((a,i)=>i===0?{...a,...change}:a)};
    assert.equal(trust.positionTrust(true,axes,feedback),'REHOME');
  }
  for (const change of [{physical:'UNKNOWN'},{latched:null},{position:'UNKNOWN'}]) {
    const feedback={...healthy,axes:healthy.axes.map((a,i)=>i===0?{...a,...change}:a)};
    assert.equal(trust.positionTrust(true,axes,feedback),'UNKNOWN');
  }
});

test('command replies reject malformed payloads and embedded firmware errors', () => {
  for (const reply of [null,undefined,{},[],false,0]) assert.throws(()=>feedback.assertSuccessfulReply(reply),/invalid command reply/);
  for (const reply of ['Error: rejected','ok\nError: fault','  Error: rejected']) assert.throws(()=>feedback.assertSuccessfulReply(reply),/Error:/);
  assert.equal(feedback.assertSuccessfulReply(''),'');
  assert.equal(feedback.assertSuccessfulReply('ok'),'ok');
});

const { createConfirmationGate } = await load('plugin/domain/confirmationGate.ts');
const { guardedMotionAvailability, guardedMotionPolicy } = await load('plugin/domain/guardedMotion.ts');
const { diagnosticEntries } = await load('plugin/composables/browserDiagnosticBuffer.ts');

test('motion confirmation is one-use, invalidated by context changes and cancellation', () => {
  const gate = createConfirmationGate();
  assert.equal(gate.take('idle'), null);
  gate.request('probe.wired', 'idle');
  assert.equal(gate.take('processing'), null);
  assert.equal(gate.take('idle'), null);
  gate.request('probe.wired', 'idle'); gate.cancel();
  assert.equal(gate.take('idle'), null);
  gate.request('probe.wired', 'profileA');
  gate.request('probe.wireless', 'profileB');
  assert.equal(gate.take('profileB'), 'probe.wireless');
  assert.equal(gate.take('profileB'), null);
});

test('probing cannot broaden idle/homing/spindle gates through imported policy', () => {
  const action = { ...profiles.DEFAULT_CNC_PROFILE.actions['probe.wired'],
    enabled: true, mode: 'macro', value: '0:/macros/reviewed.g', confirm: false,
    policy: { allowedStatuses: ['idle', 'processing'], requiredHomedAxes: [], requiresJob: false } };
  const snapshot = { connected: true, status: 'idle', homedAxes: ['Z'], jobLoaded: false };
  const stopped = { state: 'STOPPED', rpm: 0 };
  assert.equal(guardedMotionAvailability('probe.wired', action, snapshot, stopped).available, true);
  for (const change of [{connected:false}, {status:'processing'}, {homedAxes:[]}])
    assert.equal(guardedMotionAvailability('probe.wired', action, {...snapshot,...change}, stopped).available, false);
  for (const spindle of [{state:'UNKNOWN',rpm:null}, {state:'STOPPED',rpm:1}, {state:'FORWARD',rpm:0}])
    assert.equal(guardedMotionAvailability('probe.wired', action, snapshot, spindle).available, false);
  assert.equal(guardedMotionAvailability('probe.wired', {...action,mode:'gcode',value:'G30'}, snapshot, stopped).available, false);
});

test('Return W0 rejects legacy machine Z0 and requires homed XYZ with reviewed macro', () => {
  const legacy = { ...profiles.DEFAULT_CNC_PROFILE.actions['return.w0'], enabled:true, mode:'gcode', value:'G53 G0 Z0' };
  const snapshot = { connected:true, status:'idle', homedAxes:['X','Y','Z'], jobLoaded:false };
  const stopped = {state:'STOPPED',rpm:0};
  assert.equal(guardedMotionAvailability('return.w0',legacy,snapshot,stopped).available,false);
  const macro={...legacy,mode:'macro',value:'0:/macros/reviewed-return.g'};
  assert.equal(guardedMotionAvailability('return.w0',macro,{...snapshot,homedAxes:['Z']},stopped).available,false);
  assert.equal(guardedMotionAvailability('return.w0',macro,snapshot,stopped).available,true);
  assert.equal(profiles.DEFAULT_CNC_PROFILE.actions['return.w0'].enabled,false);
});

test('confirmed probe dispatch keeps its intrinsic idle/homing gate at the gateway', async () => {
  const original = machine.model.state.status;
  const action = { enabled:true,mode:'macro',value:'0:/macros/reviewed.g',confirm:false,
    policy:guardedMotionPolicy('probe.wired',{allowedStatuses:['idle','processing'],requiredHomedAxes:[],requiresJob:false,recoveryMode:'stop'}) };
  const count=machine.calls.length;
  try {
    machine.model.state.status='processing';
    await assert.rejects(adapter.sendConfiguredAction(action,'Confirmed probe'));
    machine.model.state.status='idle'; // fixture has X only: Z is still missing
    await assert.rejects(adapter.sendConfiguredAction(action,'Confirmed probe'));
    assert.equal(machine.calls.length,count);
  } finally {machine.model.state.status=original;}
});

test('Event Log captures empty accepted replies and rejection without duplicating DWC replies', async () => {
  const original = machine.reply;
  try {
    diagnosticEntries.value=[]; machine.reply='';
    await adapter.sendCncCode('M114','Read position');
    assert.ok(diagnosticEntries.value.some(row=>row.kind==='command' && /ACCEPTED.*empty reply/.test(row.message)));
    const count=machine.calls.length;
    await assert.rejects(adapter.sendCncCode('M114','Blocked query',{allowedStatuses:[],requiredHomedAxes:[],requiresJob:false}));
    assert.equal(machine.calls.length,count);
    assert.ok(diagnosticEntries.value.some(row=>/REJECTED/.test(row.message)));
    machine.reply='Error: fixture error';
    await assert.rejects(adapter.sendCncCode('M114','Read position'));
    assert.ok(diagnosticEntries.value.some(row=>/fixture error/.test(row.message)));
    machine.reply='fixture output';
    await adapter.sendCncCode('M118 P0 S"password=secret123"','Mock echo');
    assert.ok(!diagnosticEntries.value.some(row=>row.message.includes('secret123')));
    assert.equal(diagnosticEntries.value.filter(row=>row.kind==='console').length,0,
      'nonempty replies belong to the DWC UI bridge, not a second adapter echo');
    assert.ok(diagnostics.redactDiagnostic('x'.repeat(2000)).endsWith('[TRUNCATED]'));
  } finally { machine.reply=original; }
});

const {createJobPreparation,hasRunnableJob}=await load('plugin/domain/jobPreparation.ts');
const {applyControlsPatch}=await load('plugin/domain/controlsPatch.ts');
test('idle job metadata does not enable Start; explicit preparation or active job is required',()=>{
  assert.equal(hasRunnableJob('idle','previous-job.g',false),false);
  assert.equal(hasRunnableJob('idle',null,true),true);
  assert.equal(hasRunnableJob('paused','running-job.g',false),true);
  assert.equal(hasRunnableJob('paused',null,true),false);
  assert.equal(hasRunnableJob('halted','previous-job.g',true),false);
});
test('job preparation uploads without executing, and Start names the exact prepared file',async()=>{
  let context={machine:'fixture',connected:true,idle:true};const uploads=[];
  const flow=createJobPreparation({context:()=>context,unique:()=> 'unique',changed(){},upload:async(path,text)=>uploads.push({path,text})});
  await flow.prepare('part "one".g','G21\nG1 X1');
  assert.equal(uploads.length,1);assert.equal(uploads[0].text,'G21\nG1 X1');
  const selected=flow.current();assert.equal(selected.phase,'ready');
  assert.equal(flow.startCode(selected.id),`M32 "${uploads[0].path}"`);
  assert.ok(!uploads[0].path.includes('"'));
  context={...context,machine:'different'};assert.throws(()=>flow.startCode(selected.id));
  flow.invalidate();context={...context,machine:'fixture'};assert.throws(()=>flow.startCode(selected.id));
});
test('superseded upload replies cannot select an older job',async()=>{
  const pending=[];let serial=0;
  const flow=createJobPreparation({context:()=>({machine:'fixture',connected:true,idle:true}),unique:()=>String(++serial),changed(){},upload:()=>new Promise(resolve=>pending.push(resolve))});
  const first=flow.prepare('first.g','G1 X1');const oldId=flow.current().id;
  const second=flow.prepare('second.g','G1 X2');pending[1]();await second;
  pending[0]();await first;
  assert.equal(flow.current().name,'second.g');assert.equal(flow.current().phase,'ready');assert.throws(()=>flow.startCode(oldId));
});
test('failed and disconnected preparation cannot leave Start enabled',async()=>{
  let context={machine:'fixture',connected:true,idle:true};let finish;
  const flow=createJobPreparation({context:()=>context,unique:()=> 'u',changed(){},upload:()=>new Promise(resolve=>{finish=resolve;})});
  const prepare=flow.prepare('part.g','G1 X1');context={...context,connected:false};finish();await assert.rejects(prepare,/changed/);
  assert.equal(flow.current().phase,'failed');assert.throws(()=>flow.startCode(flow.current().id));
  await assert.rejects(flow.prepare('part.g','G1 X1'),/connected/);assert.equal(flow.current(),null);
});
test('reviewed control patches change only the staged controls and preserve other bindings',()=>{
  const original=profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);original.profileName='Fixture preserved';
  original.actions['spindle.start'].value='M3 S9000';
  const patch={kind:'dwccnc-controls-patch',schemaVersion:1,jog:{xyFeed:3000,zFeed:1000},actions:{'probe.wired':{enabled:true,mode:'macro',value:'0:/macros/reviewed.g'}}};
  const next=applyControlsPatch(original,patch);
  assert.equal(next.jog.xyFeed,3000);assert.equal(next.jog.zFeed,1000);assert.equal(original.jog.xyFeed,300);
  assert.deepEqual(next.driverFaults,original.driverFaults);assert.deepEqual(next.spindlePresets,original.spindlePresets);assert.equal(next.actions['spindle.start'].value,'M3 S9000');
  assert.throws(()=>applyControlsPatch(original,{...patch,actions:{'spindle.start':{value:'M3'}}}));
  assert.throws(()=>applyControlsPatch(original,{...patch,jog:{zFeed:1001}}));
});

const {createWorkZeroMarkers,zeroActionForWorkplace}=await load('plugin/domain/workZero.ts');
const {lightOutputState}=await load('plugin/domain/lighting.ts');
const {readDriverEvents}=await load('plugin/domain/driverEvents.ts');
test('built-in driver display converges from independent snapshots without replaying transitions', async () => {
 const {readBuiltInDriverEvents} = await load('plugin/domain/driverEvents.ts');
 const healthy = {};
 for (const driver of ['X', 'Y1', 'Y2', 'Z', 'A']) {
  healthy[`driver${driver}State`] = 'OK';
  healthy[`driver${driver}Fault`] = false;
 }
 for (const axis of ['X', 'Y', 'Z', 'A']) healthy[`rehome${axis}Required`] = false;
 const read = (values, connected = true) => readBuiltInDriverEvents({global: new Map(Object.entries(values))}, connected).map(event => event.state);
 const ok = ['REPORTED_OK', 'REPORTED_OK', 'REPORTED_OK', 'REPORTED_OK'];
 assert.deepEqual(read(healthy), ok);
 for (const [driver, index] of [['X', 0], ['Y1', 1], ['Y2', 1], ['Z', 2], ['A', 3]]) {
  const snapshot = {...healthy, [`driver${driver}Fault`]: true};
  const expected = [...ok];
  expected[index] = 'FAULT';
  assert.deepEqual(read(snapshot), expected);
  assert.deepEqual(readBuiltInDriverEvents({global: {...snapshot}}, true).map(event => event.state), expected);
 }
 const both = {...healthy, driverY1State: 'FAULT', driverY2Fault: 1, rehomeYRequired: true, driverZFault: true};
 assert.deepEqual(read(both), ['REPORTED_OK', 'FAULT', 'FAULT', 'REPORTED_OK']);
 assert.deepEqual(read(both, false), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
 assert.deepEqual(read({...both}), read(both));
 assert.deepEqual(read(healthy), ok);
 assert.deepEqual(read({...healthy, rehomeXRequired: true, rehomeYRequired: 1, rehomeZRequired: true, rehomeARequired: true}), ['REHOME', 'REHOME', 'REHOME', 'REHOME']);
 assert.deepEqual(read({...healthy, driverXState: 'ok', driverY2Fault: 'false', rehomeZRequired: undefined, driverAState: undefined}), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
 assert.deepEqual(read({}), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
});
const {eventCategory,normalizeEventFilter,EVENT_CATEGORIES}=await load('plugin/domain/eventFilter.ts');
test('work-zero markers require accepted command and matching readback; jogging retains the setup marker',()=>{
  const tracker=createWorkZeroMarkers();
  const axes=[{letter:'X',homed:true,visible:true,machinePosition:100,workPosition:20},{letter:'Y',homed:true,visible:true,machinePosition:80,workPosition:10}];
  tracker.observe('G54',axes,0);const ticket=tracker.begin(['X','Y'],'G54',0);
  tracker.acknowledge(ticket,true);assert.deepEqual(tracker.observe('G54',axes,1),[]);
  const zero=axes.map(axis=>({...axis,workPosition:0}));
  assert.deepEqual(tracker.observe('G54',zero,2),['X','Y']);
  assert.deepEqual(tracker.observe('G54',zero.map(axis=>({...axis,machinePosition:axis.machinePosition+5,workPosition:5})),3),['X','Y']);
  tracker.clear(['X']);assert.deepEqual(tracker.observe('G54',zero,4),['Y']);
  assert.deepEqual(tracker.observe('G55',zero,5),[]);
});
test('failed, stale and unhomed zero setup cannot remain teal',()=>{
  const tracker=createWorkZeroMarkers();const axes=[{letter:'Z',homed:true,visible:true,machinePosition:40,workPosition:0}];
  tracker.observe('ready',axes,0);let id=tracker.begin(['Z'],'ready',0);tracker.acknowledge(id,false);assert.deepEqual(tracker.observe('ready',axes,1),[]);
  id=tracker.begin(['Z'],'ready',1);tracker.acknowledge(id,true);assert.deepEqual(tracker.observe('ready',axes,10002),[]);
  id=tracker.begin(['Z'],'ready',10003);tracker.acknowledge(id,true);assert.deepEqual(tracker.observe('ready',axes,10004),['Z']);
  assert.deepEqual(tracker.observe('ready',axes.map(a=>({...a,workPosition:2})),10005),['Z']);
  id=tracker.begin(['Z'],'ready',10006);tracker.acknowledge(id,true);assert.deepEqual(tracker.observe('ready',axes.map(a=>({...a,homed:false})),10007),[]);
  assert.deepEqual(tracker.observe('disconnected',[],10008),[]);
});
test('standard work zero targets active WCS while custom G54-selecting macros cannot silently change G55',()=>{
  const action=profiles.DEFAULT_CNC_PROFILE.actions['zero.xy'];
  assert.equal(zeroActionForWorkplace(action,'G55').value,'G10 L20 P2 X0 Y0');
  assert.equal(zeroActionForWorkplace(action,'G59').value,'G10 L20 P6 X0 Y0');
  assert.throws(()=>zeroActionForWorkplace(action,'WCS ?'));
  assert.throws(()=>zeroActionForWorkplace({...action,mode:'macro',value:'0:/macros/custom.g'},'G55'));
  assert.equal(zeroActionForWorkplace({...action,mode:'macro'},'G54').mode,'macro');
});
test('work-light readback follows any positive brightness and never coerces unavailable output to OFF',()=>{
  for(const pwm of [1,.75,.5,.1])assert.equal(lightOutputState({state:{gpOut:[{pwm}]}},0,true),'on');
  assert.equal(lightOutputState({state:{gpOut:[{pwm:0}]}},0,true),'off');
  for(const pwm of [null,undefined,'0',NaN,-1,2])assert.equal(lightOutputState({state:{gpOut:[{pwm}]}},0,true),'unknown');
  assert.equal(lightOutputState({},0,true),'unknown');assert.equal(lightOutputState({state:{gpOut:[{pwm:1}]}},0,false),'unknown');
});
test('reported driver events remain advisory and missing data is not reported OK',()=>{
  const settings={enabled:true,axes:[{axis:'Y',stateGlobals:['y1','y2'],faultGlobals:['f1','f2'],rehomeGlobal:'home'}]};
  const model={global:{y1:'OK',y2:'OK',f1:false,f2:false,home:false}};
  assert.equal(readDriverEvents(settings,model,true)[0].state,'REPORTED_OK');
  assert.equal(readDriverEvents(settings,model,false)[0].state,'UNKNOWN');
  assert.equal(readDriverEvents(settings,{global:{...model.global,y2:null}},true)[0].state,'UNKNOWN');
  assert.equal(readDriverEvents(settings,{global:{...model.global,f2:true}},true)[0].state,'FAULT');
  assert.equal(readDriverEvents(settings,{global:{...model.global,home:true}},true)[0].state,'REHOME');
  assert.deepEqual(readDriverEvents({...settings,enabled:false},model,true),[]);
  assert.equal(trust.positionTrust(true,[],{enabled:false,axes:[]}),'UNKNOWN');
});
test('event filters select categories without dropping source diagnostics or forgetting unknown system kinds',()=>{
  assert.equal(eventCategory('controller-message'),'console');assert.equal(eventCategory('viewer-error'),'viewer');assert.equal(eventCategory('event-loop-delay'),'system');
  assert.deepEqual(normalizeEventFilter(['job','console','job']),['job','console']);
  assert.deepEqual(normalizeEventFilter(['unknown']),[...EVENT_CATEGORIES]);assert.deepEqual(normalizeEventFilter([]),[]);
  const source=[{kind:'job'},{kind:'console'},{kind:'connection'},{kind:'viewer-file'}];
  assert.equal(source.filter(row=>['job','console'].includes(eventCategory(row.kind))).length,2);assert.equal(source.length,4);
});
test('lighting and driver-event patches preserve strict driver admission and unrelated profile settings',()=>{
  const base=profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);
  const eventSettings={enabled:true,axes:[{axis:'X',stateGlobals:['xs'],faultGlobals:['xf'],rehomeGlobal:'xh'}]};
  const patch={kind:'dwccnc-controls-patch',schemaVersion:1,lighting:{...base.lighting,enabled:true,feedbackPort:0,on:{...base.lighting.on,enabled:true,mode:'macro',value:'0:/macros/light-on.g'},off:{...base.lighting.off,enabled:true,mode:'gcode',value:'M42 P0 S0'}},driverEvents:eventSettings};
  const result=applyControlsPatch(base,patch);assert.equal(result.lighting.enabled,true);assert.deepEqual(result.driverFaults,base.driverFaults);assert.deepEqual(result.actions,base.actions);
  assert.throws(()=>profiles.normalizeProfile({lighting:{enabled:true,feedbackPort:-1}}));
  assert.throws(()=>profiles.normalizeProfile({driverEvents:{...eventSettings,axes:[eventSettings.axes[0],eventSettings.axes[0]]}}));
});

const resetDomain = await load('plugin/domain/driverReset.ts');
const resetBinding = {axis:'Y',board:0,drivers:[1,2],macro:'0:/macros/mock-reset-y.g',enabled:true};
const resetMapping = {axis:'Y',stateGlobals:['ys1','ys2'],faultGlobals:['yf1','yf2'],rehomeGlobal:'yh'};
function resetModel() { return {move:{axes:[{letter:'X',drivers:['0.0']},{letter:'Y',drivers:['0.1','0.2']},{letter:'Z',drivers:['0.3']},{letter:'A',drivers:['0.4']}]},state:{status:'idle',upTime:100},spindles:[{state:'stopped',current:0}],boards:[{canAddress:0,drivers:[{status:0},{status:512},{status:0}]}],global:{vfdConnected:true,vfdRunning:false,vfdActualRpm:0,yh:false,yf1:true,yf2:false}}; }
const discovery = await load('plugin/domain/driverDiscovery.ts');
test('RRF driver discovery uses axis letter, complete DriverIds and CAN address', () => {
  const reference = resetModel();
  for (const [axis, ids] of Object.entries({ X: ['0.0'], Y: ['0.1', '0.2'], Z: ['0.3'], A: ['0.4'] })) {
    assert.deepEqual(discovery.discoverAxisDrivers(reference, axis).map(discovery.driverId), ids);
  }
  reference.move.axes = [
    { letter: 'B', drivers: ['3.8'] },
    { letter: 'Y', drivers: [{ board: 24, driver: 7 }, '11', '2.5'] },
    { letter: 'X', drivers: [{ board: null, driver: 9 }] },
  ];
  assert.deepEqual(discovery.discoverAxisDrivers(reference, 'Y').map(discovery.driverId), ['24.7', '0.11', '2.5']);
  assert.deepEqual(discovery.discoverAxisDrivers(reference, 'X').map(discovery.driverId), ['0.9']);
  assert.equal(discovery.discoverAxisDrivers(reference, 'A'), null);
  for (const axes of [undefined, [], [{ letter: 'Y' }], [{ letter: 'Y', drivers: ['0.1', null] }],
    [{ letter: 'Y', drivers: ['0.1', '0.1'] }], [{ letter: 'Y', drivers: ['0.1'] }, { letter: 'X', drivers: ['0.1'] }]]) {
    assert.equal(discovery.discoverAxisDrivers({ move: { axes } }, 'Y'), null);
  }
  const native = { boards: [{ canAddress: 0, drivers: [] }, { canAddress: 24, drivers: [{ status: 512 }] }, { canAddress: 2, drivers: null }] };
  assert.equal(discovery.nativeDriverStatus(native, { board: 24, driver: 0 }), 512);
  assert.equal(discovery.nativeDriverStatus(native, { board: 2, driver: 0 }), null);
  assert.equal(discovery.nativeDriverStatus(native, { board: 1, driver: 0 }), undefined);
  assert.equal(discovery.nativeDriverStatus(native, { board: 24, driver: 1 }), undefined);
});

test('driver reset admits paired external fault only with known idle and stopped spindle/VFD',()=>{
  assert.equal(resetDomain.assertResetAdmission(resetModel(),resetBinding,resetMapping).fault,true);
  for(const mutate of [m=>m.state.status='processing',m=>m.spindles[0].state='forward',m=>m.spindles[0].current=1,m=>m.global.vfdConnected=false,m=>m.global.vfdRunning=true,m=>m.global.vfdActualRpm=null,m=>delete m.global.yh,m=>m.boards[0].drivers[2].status=null,m=>m.boards[0].drivers[1].status=0,m=>m.boards[0].drivers[1].status=513]) {
    const model=resetModel(); mutate(model); assert.throws(()=>resetDomain.assertResetAdmission(model,resetBinding,resetMapping));
  }
});
test('reset completion readback never treats reply or cleared physical fault alone as recovered position',()=>{
  const model=resetModel(); assert.equal(resetDomain.resetReadback(model,resetBinding,resetMapping).clear,false);
  model.boards[0].drivers[1].status=0;
  let r=resetDomain.resetReadback(model,resetBinding,resetMapping); assert.equal(r.clear,true); assert.equal(r.rehome,false); assert.equal(r.latchesClear,false);
  model.global.yf1=false;model.global.yh=true;r=resetDomain.resetReadback(model,resetBinding,resetMapping);assert.equal(r.clear&&r.rehome&&r.latchesClear,true);
  model.boards[0].drivers[2].status=512;assert.equal(resetDomain.resetReadback(model,resetBinding,resetMapping).clear,false);
});
test('reset invokes one reviewed wrapper with a distinct request token and no inline motion',()=>{
  assert.equal(resetDomain.driverResetCode(resetBinding,123),'M98 P"0:/macros/mock-reset-y.g" R123');
  assert.throws(()=>resetDomain.driverResetCode(resetBinding,0));
  const m=resetModel();m.boards[0].drivers[1].status=0;m.global.yf1=false;m.global.yh=true;
  assert.throws(()=>resetDomain.assertResetOutcome(m,resetBinding,resetMapping,123));
  Object.assign(m.global,{cncResetAxis:'Y',cncResetOperation:122,cncResetOutcome:'success'});assert.throws(()=>resetDomain.assertResetOutcome(m,resetBinding,resetMapping,123));
  m.global.cncResetOperation=123;assert.equal(resetDomain.assertResetOutcome(m,resetBinding,resetMapping,123).rehome,true);
  m.global.cncResetOutcome='started';assert.throws(()=>resetDomain.assertResetOutcome(m,resetBinding,resetMapping,123));
});test('reset profile rejects injection, reused physical drivers, single Y and unsupported axes',()=>{
  const settings={enabled:true,axes:[resetBinding]};
  assert.equal(profiles.normalizeProfile({driverReset:settings}).driverReset.axes[0].axis,'Y');
  for(const binding of [{...resetBinding,macro:'0:/macros/bad.g"\nM3'},{...resetBinding,macro:'0:/macros/../bad.g'},{...resetBinding,drivers:[1]},{...resetBinding,drivers:[1,1]},{...resetBinding,axis:'B',drivers:[4]},{...resetBinding,axis:'A',drivers:[4,5]}]) assert.throws(()=>profiles.normalizeProfile({driverReset:{enabled:true,axes:[binding]}}));
});
test('event fault/rehome blocks normal plugin actions; homing remains separate and stop available',()=>{
  const machine={connected:true,status:'idle',homedAxes:['X','Y'],jobLoaded:true,driverEvents:[{axis:'Y',state:'FAULT'}]};
  const normal={allowedStatuses:['idle'],requiredHomedAxes:[],requiresJob:false};
  assert.equal(policy.evaluateActionAvailability(true,normal,machine).available,false);
  assert.equal(policy.evaluateActionAvailability(true,{...normal,recoveryMode:'homing'},machine).available,false);
  assert.equal(policy.evaluateActionAvailability(true,{...normal,recoveryMode:'stop'},machine).available,true);
  machine.driverEvents[0].state='REHOME';assert.equal(policy.evaluateActionAvailability(true,normal,machine).available,false);assert.equal(policy.evaluateActionAvailability(true,{...normal,recoveryMode:'homing'},machine).available,true);
  machine.driverEvents=[];machine.resetting=true;assert.equal(policy.evaluateActionAvailability(true,normal,machine).available,false);
});


const resetAdapter=await load('plugin/infrastructure/dwc/driverResetAdapter.ts');
async function withResetTransport(run) {
  const old={fetch:globalThis.fetch,location:globalThis.location,connector:machine.connector,isSbcMode:machine.isSbcMode,cache:globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile,reply:machine.reply};
  const profile=profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);profile.experimentalDriverRecovery=true;profile.driverReset={enabled:true,axes:[resetBinding]};profile.driverEvents={enabled:true,axes:[resetMapping]};
  globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile=profile;machine.connector={hostname:'test.local'};machine.isSbcMode=true;machine.reply='';globalThis.location={host:'test.local',protocol:'http:'};machine.calls=[];
  try { await run(profile); } finally { Object.assign(globalThis,{fetch:old.fetch,location:old.location});machine.connector=old.connector;machine.isSbcMode=old.isSbcMode;machine.reply=old.reply;globalThis.__dwccncTest.cache.plugins.DWCCNC.machineProfile=old.cache; }
}
test('reset transport sends exactly one guarded macro, independently verifies matching outcome and never homes',async()=>{
  await withResetTransport(async()=>{
    let reads=0;
    globalThis.fetch=async()=>({ok:true,json:async()=>{
      const m=resetModel();if(reads++>0){const token=Number(machine.calls.at(-1)[0].match(/ R(\d+)$/)[1]);m.boards[0].drivers[1].status=0;Object.assign(m.global,{yf1:false,yh:true,cncResetOperation:token,cncResetAxis:'Y',cncResetOutcome:'success'});m.state.upTime=101;}return m;
    }});
    assert.match(await resetAdapter.requestDriverReset('Y'),/Home \/ square Y/);assert.equal(reads,2);assert.equal(machine.calls.length,1);assert.match(machine.calls[0][0],/^M98 .* R\d+$/);
  });
});
test('configured rotary A requires its own fault and verifies only a correlated A reset', async () => {
  await withResetTransport(async profile => {
    const mapping = { axis: 'A', stateGlobals: ['as1'], faultGlobals: ['af1'], rehomeGlobal: 'ah' };
    profile.driverEvents = { enabled: false, axes: [] };
    profile.driverReset.axes = [{ axis: 'A', board: 0, drivers: [4], enabled: true, macro: '0:/macros/mock-reset-a.g', feedback: mapping }];
    let status = 0;
    globalThis.fetch = async () => ({ ok: true, json: async () => {
      const model = resetModel();
      model.boards[0].drivers[4] = { status };
      Object.assign(model.global, { as1: 'FAULT', af1: true, ah: false });
      if (machine.calls.length) {
        const operation = Number(machine.calls[0][0].match(/ R(\d+)$/)[1]);
        model.boards[0].drivers[4].status = 0;
        Object.assign(model.global, { af1: false, ah: true, cncResetOperation: operation, cncResetAxis: 'A', cncResetOutcome: 'success' });
      }
      return model;
    }});
    await assert.rejects(resetAdapter.requestDriverReset('A'), /mapped external-driver fault/);
    assert.equal(machine.calls.length, 0);
    status = 512;
    assert.match(await resetAdapter.requestDriverReset('A'), /Home A separately/);
    assert.equal(machine.calls.length, 1);
    assert.match(machine.calls[0][0], /^M98 P"0:\/macros\/mock-reset-a\.g" R\d+$/);
  });
});
function configureRotaryReset(profile) {
  profile.driverEvents = { enabled: false, axes: [] };
  const binding = { axis: 'A', board: 0, drivers: [4], enabled: true, macro: '0:/macros/mock-reset-a.g',
    feedback: { axis: 'A', stateGlobals: ['as1'], faultGlobals: ['af1'], rehomeGlobal: 'ah' } };
  profile.driverReset.axes = [binding];
  const model = resetModel();
  model.boards[0].drivers[4] = { status: 512 };
  Object.assign(model.global, { as1: 'FAULT', af1: true, ah: false });
  return { binding, model };
}

test('rotary A rejects unsafe inputs before issuing any command', async () => {
  const cases = [
    ['missing binding', p => { p.driverReset.axes = []; }, /binding|axes/],
    ['incomplete feedback', (_, b) => { b.feedback.faultGlobals = []; }, /feedback/],
    ['missing controller feedback', (_, _b, m) => { delete m.global.as1; }, /known state/],
    ['unknown physical status', (_, _b, m) => { m.boards[0].drivers[4].status = null; }, /mapped external-driver fault/],
    ['wrong board', (_, b) => { b.board = 1; }, /differs from the controller driver assignment/],
    ['wrong driver', (_, b) => { b.drivers = [1]; }, /differs from the controller driver assignment/],
    ['missing axis assignment', (_, _b, m) => { delete m.move; }, /Complete controller driver assignment/],
    ['missing macro', (_, b) => { delete b.macro; }, /macro/],
    ['invalid macro', (_, b) => { b.macro = '0:/macros/../bad.g'; }, /macro/],
    ['not idle', (_, _b, m) => { m.state.status = 'processing'; }, /idle controller/],
    ['spindle running', (_, _b, m) => { m.spindles[0].current = 1; }, /spindle outputs/],
    ['VFD running', (_, _b, m) => { m.global.vfdRunning = true; }, /stopped VFD/],
    ['fresh snapshot unavailable', () => { throw new Error('fresh snapshot unavailable'); }, /fresh snapshot unavailable/],
  ];
  for (const [name, mutate, expected] of cases) {
    await withResetTransport(async profile => {
      const { binding, model } = configureRotaryReset(profile);
      if (name !== 'fresh snapshot unavailable') mutate(profile, binding, model);
      globalThis.fetch = async (_url, options) => {
        assert.equal(options.cache, 'no-store');
        if (name === 'fresh snapshot unavailable') mutate();
        return { ok: true, json: async () => model };
      };
      await assert.rejects(resetAdapter.requestDriverReset('A'), expected, name);
      assert.equal(machine.calls.length, 0, name);
    });
  }
});

test('rotary A rejects a concurrent request and an outcome from another axis', async () => {
  await withResetTransport(async profile => {
    const { model } = configureRotaryReset(profile);
    let release;
    globalThis.fetch = () => new Promise(resolve => {
      release = () => resolve({ ok: true, json: async () => model });
    });
    const pending = resetAdapter.requestDriverReset('A');
    await assert.rejects(resetAdapter.requestDriverReset('A'), /pending/);
    assert.equal(machine.calls.length, 0);
    globalThis.fetch = async () => ({ ok: true, json: async () => {
      const operation = Number(machine.calls[0][0].match(/ R(\d+)$/)[1]);
      model.boards[0].drivers[4].status = 0;
      Object.assign(model.global, { af1: false, ah: true, cncResetOperation: operation, cncResetAxis: 'X', cncResetOutcome: 'success' });
      return model;
    }});
    release();
    await assert.rejects(pending, /Reset not verified/);
    assert.equal(machine.calls.length, 1);
  });
});

test('single-driver Y with a reviewed discovered target resets on SBC without a motion-policy change', async () => {
  await withResetTransport(async profile => {
    profile.driverEvents = { enabled: false, axes: [] };
    const feedback = { axis: 'Y', stateGlobals: ['ys1'], faultGlobals: ['yf1'], rehomeGlobal: 'yh' };
    profile.driverReset.axes = [{ axis: 'Y', driverIds: ['24.0'], macro: resetBinding.macro, enabled: true, feedback }];
    globalThis.fetch = async (url, options) => {
      assert.equal(url, '/machine/status');
      assert.equal(options.cache, 'no-store');
      const model = resetModel();
      model.move.axes = [{ letter: 'Y', drivers: ['24.0'] }];
      model.boards.push({ canAddress: 24, drivers: [{ status: 512 }] });
      Object.assign(model.global, { ys1: 'FAULT' });
      if (machine.calls.length) {
        model.boards[1].drivers[0].status = 0;
        Object.assign(model.global, { yf1: false, yh: true, cncResetOperation: Number(machine.calls[0][0].match(/ R(\d+)$/)[1]), cncResetAxis: 'Y', cncResetOutcome: 'success' });
      }
      return { ok: true, json: async () => model };
    };
    machine.isSbcMode = false;
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /Connected SBC session required/);
    assert.equal(machine.calls.length, 0);
    machine.isSbcMode = true;
    assert.match(await resetAdapter.requestDriverReset('Y'), /reset readback clear/);
    assert.equal(machine.calls.length, 1);
  });
});

test('driver reset rejects remapped legacy and discovered targets even when the old output is in alarm', async () => {
  for (const automatic of [false, true]) {
    await withResetTransport(async profile => {
      if (automatic) profile.driverReset.axes = [{ axis: 'Y', driverIds: ['0.1', '0.2'], macro: resetBinding.macro, enabled: true }];
      const model = resetModel();
      model.move.axes = [{ letter: 'Y', drivers: ['0.0', '0.2'] }];
      globalThis.fetch = async () => ({ ok: true, json: async () => model });
      await assert.rejects(resetAdapter.requestDriverReset('Y'), /differs from the controller driver assignment/);
      assert.equal(machine.calls.length, 0);
      model.move.axes[0].drivers = ['0.1', '0.2'];
      model.boards[0].drivers[2].status = null;
      await assert.rejects(resetAdapter.requestDriverReset('Y'), /mapped external-driver fault/);
      assert.equal(machine.calls.length, 0);
    });
  }
});

test('a mapping change after dispatch invalidates reset readback without retry', async () => {
  await withResetTransport(async () => {
    globalThis.fetch = async () => {
      const model = resetModel();
      if (machine.calls.length) {
        model.move.axes = [{ letter: 'Y', drivers: ['0.0', '0.2'] }];
        Object.assign(model.global, { cncResetOperation: Number(machine.calls[0][0].match(/ R(\d+)$/)[1]), cncResetAxis: 'Y', cncResetOutcome: 'success' });
      }
      return { ok: true, json: async () => model };
    };
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /differs from the controller driver assignment/);
    assert.equal(machine.calls.length, 1);
  });
});

test('independent Display Only reset sends one verified paired reset and does not activate motion interlocks', async () => {
  await withResetTransport(async profile => {
    profile.driverEvents = { enabled: false, axes: [] };
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /binding and driver event mapping/);
    assert.equal(machine.calls.length, 0);
    profile.driverReset.axes = [{ ...resetBinding, feedback: resetMapping }];
    const normal = { allowedStatuses: ['idle'], requiredHomedAxes: [], requiresJob: false };
    assert.equal(policy.evaluateActionAvailability(true, normal, {
      connected: true, status: 'idle', homedAxes: [], jobLoaded: true,
      driverEvents: readDriverEvents(profile.driverEvents, resetModel(), true),
    }).available, true);
    let reads = 0;
    globalThis.fetch = async () => ({ ok: true, json: async () => {
      const model = resetModel();
      Object.assign(model.global, { ys1: 'FAULT', ys2: 'OK' });
      if (reads++ > 0) {
        const token = Number(machine.calls.at(-1)[0].match(/ R(\d+)$/)[1]);
        model.boards[0].drivers[1].status = 0;
        Object.assign(model.global, { yf1: false, yh: true, cncResetOperation: token, cncResetAxis: 'Y', cncResetOutcome: 'success' });
        model.state.upTime = 101;
      }
      return model;
    } });
    assert.match(await resetAdapter.requestDriverReset('Y'), /Home \/ square Y/);
    assert.equal(machine.calls.length, 1);
    assert.equal(reads, 2);
  });
});

test('independent reset denies incomplete mapping, unknown feedback and an explicitly disabled event map', async () => {
  await withResetTransport(async profile => {
    profile.driverEvents = { enabled: false, axes: [] };
    for (const [feedback, reason] of [
      [null, /driverReset.feedback/],
      [{ ...resetMapping, axis: 'X' }, /must match the reset axis/],
      [{ ...resetMapping, stateGlobals: ['ys1', 'ys1'] }, /distinct global identifiers/],
    ]) {
      profile.driverReset.axes = [{ ...resetBinding, feedback }];
      await assert.rejects(resetAdapter.requestDriverReset('Y'), reason);
      assert.equal(machine.calls.length, 0);
    }
    profile.driverReset.axes = [{ ...resetBinding, feedback: { ...resetMapping, faultGlobals: ['yf1'] } }];
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /one global per bound driver/);
    profile.driverReset.axes = [{ ...resetBinding, feedback: resetMapping }];
    globalThis.fetch = async () => ({ ok: true, json: async () => resetModel() });
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /known state and fault globals/);
    profile.driverEvents = { enabled: false, axes: [resetMapping] };
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /binding and driver event mapping/);
    assert.equal(machine.calls.length, 0);
  });
});

test('independent clients keep legacy fault, admission and reset decisions across display changes and reload', async () => {
  const original = { test: globalThis.__dwccncTest, storage: globalThis.localStorage, fetch: globalThis.fetch, location: globalThis.location };
  const preferenceKey = 'dwccnc.builtInDriverMonitoring.v1';
  const normal = { allowedStatuses: ['idle'], requiredHomedAxes: [], requiresJob: false };
  const currentEvents = { enabled: true, axes: [resetMapping] };
  const profile = profiles.cloneProfile(profiles.DEFAULT_CNC_PROFILE);
  profile.experimentalDriverRecovery = true;
  profile.driverReset = { enabled: true, axes: [resetBinding] }; // beta57 shape
  const clients = [new Map([[preferenceKey, 'false']]), new Map([[preferenceKey, 'true']])];
  async function exercise(scope, storage, expectedDisplay) {
    const snapshot = resetModel();
    Object.assign(snapshot.global, { ys1: 'FAULT', ys2: 'OK', driverY1State: 'FAULT' });
    const calls = [];
    const client = vue.reactive({
      ...machine, connector: { hostname: 'fixture.test' }, isSbcMode: true,
      model: { ...machine.model, ...snapshot },
      download: async () => JSON.stringify({ kind: 'dwccnc-driver-events', schemaVersion: 1, driverEvents: currentEvents }),
      sendCode: async code => { calls.push(code); return ''; },
    });
    const configured = vue.reactive(structuredClone(profile));
    globalThis.__dwccncTest = { vue, machine: client, cache: {
      plugins: { DWCCNC: { machineProfile: configured } }, registerPluginData() {},
    } };
    globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    globalThis.location = { host: 'fixture.test', protocol: 'http:' };
    const display = await load('plugin/composables/useStatusDisplay.ts', scope);
    const shared = await load('plugin/composables/useSharedDriverEvents.ts', scope);
    const adapter = await load('plugin/infrastructure/dwc/driverResetAdapter.ts', scope);
    const { useCncMachineState } = await load('plugin/composables/useCncMachineState.ts', scope);
    await shared.refreshSharedDriverEvents();
    const state = useCncMachineState();
    assert.equal(display.builtInDriverMonitoring.value, expectedDisplay);
    assert.deepEqual(state.driverEvents.value, [{ axis: 'Y', state: 'FAULT' }]);
    assert.deepEqual(state.advisoryDriverEvents.value, expectedDisplay ? state.driverEvents.value : []);
    assert.equal(policy.evaluateActionAvailability(true, normal, state.availabilitySnapshot.value).available, false);
    display.setBuiltInDriverMonitoring(!expectedDisplay);
    assert.deepEqual(state.advisoryDriverEvents.value, !expectedDisplay ? state.driverEvents.value : []);
    assert.deepEqual(state.driverEvents.value, [{ axis: 'Y', state: 'FAULT' }]);
    assert.equal(policy.evaluateActionAvailability(true, normal, state.availabilitySnapshot.value).available, false);
    display.setBuiltInDriverMonitoring(expectedDisplay);
    client.isReconnecting = true;
    await shared.refreshSharedDriverEvents();
    assert.equal(state.connected.value, false);
    client.isReconnecting = false;
    await shared.refreshSharedDriverEvents();
    assert.deepEqual(state.driverEvents.value, [{ axis: 'Y', state: 'FAULT' }]);
    let reads = 0;
    globalThis.fetch = async () => ({ ok: true, json: async () => {
      const model = structuredClone(snapshot);
      if (reads++ > 0) {
        model.boards[0].drivers[1].status = 0;
        model.state.upTime++;
        Object.assign(model.global, { yf1: false, yh: true, cncResetAxis: 'Y',
          cncResetOperation: Number(calls.at(-1).match(/ R(\d+)$/)[1]), cncResetOutcome: 'success' });
      }
      return model;
    } });
    assert.match(await adapter.requestDriverReset('Y'), /Home \/ square Y/);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /^M98 .* R\d+$/);

    client.isReconnecting = true;
    await shared.refreshSharedDriverEvents();
    client.isReconnecting = false;
    client.download = async () => { throw new Error('No legacy file'); };
    await shared.refreshSharedDriverEvents();
    assert.deepEqual(state.driverEvents.value, []);
    assert.equal(state.advisoryDriverEvents.value.find(event => event.axis === 'Y')?.state, expectedDisplay ? 'FAULT' : undefined);
    assert.equal(policy.evaluateActionAvailability(true, normal, state.availabilitySnapshot.value).available, true);
    display.setBuiltInDriverMonitoring(!expectedDisplay);
    assert.equal(policy.evaluateActionAvailability(true, normal, state.availabilitySnapshot.value).available, true);
    await assert.rejects(adapter.requestDriverReset('Y'), /binding and driver event mapping/);
    assert.equal(calls.length, 1);
    configured.driverReset.axes[0].feedback = structuredClone(resetMapping);
    reads = 0;
    assert.match(await adapter.requestDriverReset('Y'), /Home \/ square Y/);
    assert.equal(calls.length, 2);
    assert.equal(policy.evaluateActionAvailability(true, normal, state.availabilitySnapshot.value).available, true);
  }
  try {
    await exercise('driver-client-a', clients[0], false);
    await exercise('driver-client-b', clients[1], true);
    await exercise('driver-client-a-reloaded', clients[0], true);
    await exercise('driver-client-b-reloaded', clients[1], false);
  } finally {
    Object.assign(globalThis, { __dwccncTest: original.test, localStorage: original.storage, fetch: original.fetch, location: original.location });
  }
});

test('failed reset admission, disabled config and transport failure send no command',async()=>{
  await withResetTransport(async profile=>{
    globalThis.fetch=async()=>{throw new Error('snapshot unavailable');};await assert.rejects(resetAdapter.requestDriverReset('Y'),/snapshot unavailable/);assert.equal(machine.calls.length,0);
    globalThis.fetch=async()=>({ok:true,json:async()=>{const m=resetModel();m.global.vfdRunning=true;return m;}});await assert.rejects(resetAdapter.requestDriverReset('Y'),/stopped VFD/);assert.equal(machine.calls.length,0);
    profile.driverReset.enabled=false;await assert.rejects(resetAdapter.requestDriverReset('Y'),/binding/);assert.equal(machine.calls.length,0);
  });
});
test('reset rejects command errors without automatic retries or clearing requirements',async()=>{
  await withResetTransport(async()=>{
    globalThis.fetch=async()=>({ok:true,json:async()=>resetModel()});machine.reply='Error: Reset failed';await assert.rejects(resetAdapter.requestDriverReset('Y'),/Reset failed/);assert.equal(machine.calls.length,1);
  });
});
test('concurrent reset and changed profile before dispatch are rejected',async()=>{
  await withResetTransport(async profile=>{
    let release;globalThis.fetch=()=>new Promise(resolve=>release=()=>resolve({ok:true,json:async()=>resetModel()}));
    const pending=resetAdapter.requestDriverReset('Y');await assert.rejects(resetAdapter.requestDriverReset('Y'),/pending/);profile.driverReset.axes[0].macro='0:/macros/changed.g';release();await assert.rejects(pending,/configuration changed/);assert.equal(machine.calls.length,0);
  });
});

const numbers=await load('plugin/domain/numericDisplay.ts');
test('numeric readouts remove binary tails while retaining intentional fractions and tiny steps',()=>{
 assert.equal(numbers.formatNumeric(1.1*100),'110');assert.equal(numbers.cleanNumeric(1.1*100),110);
 assert.equal(numbers.formatNumeric(0.1+0.2),'0.3');assert.equal(numbers.formatNumeric(110.125),'110.125');assert.equal(numbers.formatNumeric(0.000001),'0.000001');assert.equal(numbers.formatNumeric(0.0000001),'1e-7');assert.equal(numbers.formatNumeric(-0),'0');
 for(const value of [null,undefined,NaN,Infinity,-Infinity]) assert.equal(numbers.formatNumeric(value),'---');
});
test('numeric override increments do not accumulate tails or exceed limits',()=>{
 let value=110.00000000000001;assert.equal(numbers.stepNumeric(value,5,1,10,200),115);
 for(let i=0;i<100;i++) value=numbers.stepNumeric(numbers.stepNumeric(value,5,1,10,200),5,-1,10,200);
 assert.equal(value,110);assert.equal(numbers.stepNumeric(0.2,0.1,1,0,1),0.3);assert.equal(numbers.stepNumeric(199,5,1,10,200),200);assert.equal(numbers.stepNumeric(11,5,-1,10,200),10);assert.equal(numbers.stepNumeric(NaN,5,1,10,200),null);
});
test('numeric settings reject empty/nonfinite values but retain fractional feed and RPM',()=>{
 for(const input of [{jog:{xyFeed:NaN}},{jog:{xyFeed:null}},{spindleOverride:{stepRpm:Infinity}},{probes:{wiredIndex:0.5}},{lighting:{feedbackPort:0.5}}]) assert.throws(()=>profiles.normalizeProfile(input));
 const p=profiles.normalizeProfile({jog:{xyFeed:3000.125,xyFeedStep:1.25},spindleOverride:{stepRpm:100.5}});assert.equal(p.jog.xyFeed,3000.125);assert.equal(p.jog.xyFeedStep,1.25);assert.equal(p.spindleOverride.stepRpm,100.5);
});
test('live feed selector normalizes percent conversion independently of display',()=>{
 const previous=machine.model.move.speedFactor;machine.model.move.speedFactor=1.1;try {assert.equal(useCncMachineState().feed.value.overridePercent,110);}finally{machine.model.move.speedFactor=previous;}
});

const dro=await load('plugin/domain/droPosition.ts');
const noDriverProof={enabled:false,axes:[]};
const droAxes=()=>['X','Y','Z','A'].map((letter,i)=>({letter,visible:true,homed:true,workPosition:100+i,machinePosition:200+i}));
test('DRO hides controller coordinates for unhomed axes without mutating raw values',()=>{
 const axes=droAxes();axes[0].homed=false;const before=structuredClone(axes);
 assert.deepEqual(dro.droPosition('X',axes,true,[],noDriverProof,'IDLE'),{letter:'X',reason:'NOT HOMED',relative:false,work:null,machine:null});assert.deepEqual(axes,before);
 assert.equal(dro.droPosition('Z',axes,true,[],noDriverProof,'IDLE').work,102);
 axes[0].homed=true;assert.equal(dro.droPosition('X',axes,true,[],noDriverProof,'IDLE').machine,200);
});
test('DRO hides event fault/rehome and physical/latch invalidation per logical axis',()=>{
 const axes=droAxes();for(const state of ['FAULT','REHOME']){assert.equal(dro.droPosition('Y',axes,true,[{axis:'Y',state}],noDriverProof,'IDLE').reason,'REHOME REQUIRED');assert.equal(dro.droPosition('X',axes,true,[{axis:'Y',state}],noDriverProof,'IDLE').reason,null);}
 for(const invalid of [{physical:'FAULT',latched:false,position:'UNKNOWN'},{physical:'OK',latched:true,position:'UNKNOWN'},{physical:'OK',latched:false,position:'REHOME'}]) assert.equal(dro.droPosition('Y',axes,true,[],{enabled:true,axes:[{axis:'Y',...invalid}]},'IDLE').reason,'REHOME REQUIRED');
 assert.equal(dro.droPosition('Y',axes,true,[{axis:'Y',state:'REPORTED_OK'}],noDriverProof,'IDLE').reason,null);
});
test('DRO disconnect, missing/nonfinite data, duplicate axes and controller restart hide both positions',()=>{
 const axes=droAxes();assert.equal(dro.droPosition('X',axes,false,[],noDriverProof,'IDLE').reason,'OFFLINE');
 for(const status of ['HALTED','STARTING','UPDATING','UNKNOWN']) assert.equal(dro.droPosition('X',axes,true,[],noDriverProof,status).reason,'UNAVAILABLE');
 for(const value of [null,NaN,Infinity]){const broken=droAxes();broken[0].workPosition=value;assert.equal(dro.droPosition('X',broken,true,[],noDriverProof,'IDLE').machine,null);}
 assert.equal(dro.droPosition('X',[],true,[],noDriverProof,'IDLE').reason,'NO DATA');assert.equal(dro.droPosition('X',[axes[0],axes[0]],true,[],noDriverProof,'IDLE').reason,'NO DATA');
});
test('DRO does not conflate homing with enabled driver monitoring or zero work position',()=>{
 const axes=droAxes();axes[2].workPosition=0;const result=dro.droPosition('Z',axes,true,[],noDriverProof,'IDLE');assert.equal(result.reason,null);assert.equal(result.work,0);
 const unknown={enabled:true,reason:'Driver heartbeat unavailable',axes:[{axis:'Z',physical:'UNKNOWN',latched:null,position:'UNKNOWN'}]};assert.equal(dro.droPosition('Z',axes,true,[],unknown,'IDLE').work,0);
 axes[3].homed=false;assert.equal(dro.droPosition('A',axes,true,[],noDriverProof,'IDLE').reason,null);
});

const channelSelect=await load('plugin/domain/statusChannel.ts');
const idleHttp={name:'HTTP',active:true,motionSystem:0,inMacro:false,currentFile:'',axesRelative:false,distanceUnit:'mm'};
test('idle modes use HTTP channel, ignoring empty currentFile on other active channels',()=>{
 const channels=[idleHttp,...['File','SBC','USB','Telnet','File2'].map(name=>({...idleHttp,name,axesRelative:true,distanceUnit:'in'}))];
 assert.deepEqual(channelSelect.statusChannel(channels,0,'HTTP','idle'),{mode:'ABS',units:'mm',channel:'HTTP'});
 assert.equal(channelSelect.statusChannel([{...idleHttp,axesRelative:true,distanceUnit:'in'}],0,'HTTP','idle').mode,'INC');
 assert.equal(channelSelect.statusChannel([{...idleHttp,axesRelative:true,distanceUnit:'in'}],0,'HTTP','idle').units,'inch');
 assert.equal(channelSelect.statusChannel([idleHttp,idleHttp],0,'HTTP','idle').mode,'UNKNOWN');
});
test('file modes take precedence and never fall back across a running macro, missing file channel or motion system',()=>{
 const file={...idleHttp,name:'File',currentFile:'job.g',axesRelative:true,distanceUnit:'in'};
 assert.equal(channelSelect.statusChannel([idleHttp,file],0,'HTTP','processing').channel,'File');
 assert.equal(channelSelect.statusChannel([idleHttp,{...file,inMacro:true}],0,'HTTP','processing').mode,'UNKNOWN');
 assert.equal(channelSelect.statusChannel([idleHttp],0,'HTTP','processing').mode,'UNKNOWN');
 assert.equal(channelSelect.statusChannel([idleHttp,{...file,motionSystem:1}],0,'HTTP','processing').mode,'UNKNOWN');
});
test('position summary distinguishes homing from strict physical confidence and explicit fault invalidation',()=>{
 const axes=['X','Y','Z'].map(letter=>({letter,homed:true}));const disabled={enabled:false,axes:[]};
 assert.equal(trust.positionSummary(true,axes,disabled,[]),'HOMED');assert.equal(trust.positionSummary(false,axes,disabled,[]),'UNKNOWN');
 assert.equal(trust.positionSummary(true,axes,disabled,[{axis:'Y',state:'REPORTED_OK'}]),'HOMED');assert.equal(trust.positionSummary(true,axes,disabled,[{axis:'Y',state:'FAULT'}]),'REHOME');
 assert.equal(trust.positionSummary(true,axes.map(a=>({...a,homed:false})),disabled,[]),'REHOME');
 const healthy={enabled:true,axes:axes.map(({letter})=>({axis:letter,physical:'OK',latched:false,position:'TRUSTED'}))};assert.equal(trust.positionSummary(true,axes,healthy,[]),'TRUSTED');assert.equal(trust.positionSummary(true,axes,{...healthy,reason:'STALE'},[]),'HOMED');
});
const sharedParse=await load('plugin/domain/sharedDriverEvents.ts');
const sharedConfig={kind:'dwccnc-driver-events',schemaVersion:1,driverEvents:{enabled:true,axes:[{axis:'X',stateGlobals:['xs'],faultGlobals:['xf'],rehomeGlobal:'xh'}]}};
test('shared event file admits event mappings only and rejects command-bearing/malformed/oversized data',()=>{
 assert.equal(sharedParse.parseSharedDriverEvents(JSON.stringify(sharedConfig)).enabled,true);
 for(const source of [{...sharedConfig,actions:{'spindle.start':{value:'M3'}}},{...sharedConfig,schemaVersion:2},{...sharedConfig,driverEvents:{}},{...sharedConfig,driverEvents:{enabled:true,axes:[]}}]) assert.throws(()=>sharedParse.parseSharedDriverEvents(JSON.stringify(source)));
 assert.throws(()=>sharedParse.parseSharedDriverEvents(' '.repeat(16385)));assert.throws(()=>sharedParse.parseSharedDriverEvents('{'));
});
const sharedEvents=await load('plugin/composables/useSharedDriverEvents.ts');
test('shared machine event mappings override local display without overwriting profiles or leaking across connections',async()=>{
 const saved={download:machine.download,connector:machine.connector};const local={enabled:false,axes:[]};
 try{
  machine.connector={hostname:'shared-fixture'};let reads=0;machine.download=async(...args)=>{reads++;assert.equal(args[0].filename,'0:/sys/dwccnc-driver-events.json');return JSON.stringify(sharedConfig);};
  await Promise.all([sharedEvents.refreshSharedDriverEvents(),sharedEvents.refreshSharedDriverEvents()]);assert.equal(reads,1);assert.equal(sharedEvents.effectiveDriverEvents(local).enabled,true);assert.equal(local.enabled,false);
  machine.connector={hostname:'other-fixture'};assert.equal(sharedEvents.effectiveDriverEvents(local).enabled,false);
  machine.download=async()=>{throw new Error('missing file');};await sharedEvents.refreshSharedDriverEvents();assert.equal(sharedEvents.effectiveDriverEvents(local).enabled,false);assert.match(sharedEvents.sharedEventsSource.value,/unavailable/);
 }finally{machine.connector=saved.connector;machine.download=saved.download;}
});
test('late shared-file response cannot enable driver events after disconnect',async()=>{
 const saved={download:machine.download,connector:machine.connector};let release;
 try{machine.connector={hostname:'late-fixture'};machine.download=()=>new Promise(resolve=>release=resolve);const pending=sharedEvents.refreshSharedDriverEvents();machine.isReconnecting=true;await sharedEvents.refreshSharedDriverEvents();release(JSON.stringify(sharedConfig));await pending;machine.isReconnecting=false;assert.equal(sharedEvents.effectiveDriverEvents({enabled:false,axes:[]}).enabled,false);}finally{machine.connector=saved.connector;machine.download=saved.download;machine.isReconnecting=false;}
});

test('shared event file refuses nested action/config keys instead of treating it as a command profile',()=>{
 const source={...sharedConfig,driverEvents:{...sharedConfig.driverEvents,actions:{start:'M3'}}};assert.throws(()=>sharedParse.parseSharedDriverEvents(JSON.stringify(source)));
});
test('button click gain is three times previous amplitude and mute prevents synthesis',async()=>{
 const previous={AudioContext:globalThis.AudioContext,Element:globalThis.Element};const peaks=[];
 class ElementFixture {closest(){return {};}}
 globalThis.Element=ElementFixture;
 globalThis.AudioContext=class{state='running';currentTime=0;destination={};createGain(){return {gain:{setValueAtTime:value=>peaks.push(value),exponentialRampToValueAtTime(){}},connect(){}};}createOscillator(){return {frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},start(){},stop(){}};}};
 try{const sound=await load('plugin/composables/useButtonFeedback.ts');sound.buttonSoundEnabled.value=true;sound.playButtonFeedback({target:new ElementFixture()});assert.equal(peaks[0],0.132*3);sound.buttonSoundEnabled.value=false;sound.playButtonFeedback({target:new ElementFixture()});assert.equal(peaks.length,1);}finally{Object.assign(globalThis,previous);}
});

test('zero markers survive staggered position updates and rotary A has a relative readout',()=>{
 const t=createWorkZeroMarkers();const a=[{letter:'X',homed:true,machinePosition:100,workPosition:0}];
 t.observe('G54',a,0);const id=t.begin(['X'],'G54',0);t.acknowledge(id,true);
 assert.deepEqual(t.observe('G54',a,1),['X']);
 assert.deepEqual(t.observe('G54',[{...a[0],machinePosition:105}],2),['X']);
 assert.deepEqual(t.observe('G54',[{...a[0],machinePosition:105,workPosition:5}],3),['X']);
 const axes=droAxes();axes[3].homed=false;
 const row=dro.droPosition('A',axes,true,[],noDriverProof,'IDLE');
 assert.equal(row.relative,true);assert.equal(row.work,103);assert.equal(row.machine,203);
 assert.equal(dro.droPosition('A',axes,false,[],noDriverProof,'IDLE').reason,'OFFLINE');
 const action={...profiles.DEFAULT_CNC_PROFILE.actions['zero.a'],enabled:true};
 assert.deepEqual(zeroActionForWorkplace(action,'G54').policy.requiredHomedAxes,[]);
});

test('XY homing indicator uses X and Y only, including partial and missing data',()=>{
 const axes=droAxes();axes[2].homed=false;
 assert.equal(dro.homedGroup(axes,['X','Y']),true);
 axes[1].homed=false;axes[2].homed=true;
 assert.equal(dro.homedGroup(axes,['X','Y']),false);
 assert.equal(dro.homedGroup(axes.filter(a=>a.letter!=='Y'),['X','Y']),false);
 assert.equal(dro.homedGroup([...axes,axes[0]],['X','Y']),false);
});

const liveJob = await load('plugin/domain/liveJob.ts');
test('live source maps exact UTF-8 offsets and rejects invalid bytes', () => {
  for(const text of ['; \u0440\u0443\u0441\u0441\u043a\u0438\u0439 \u{1f600}\r\nG1 X1\nM5','\ufeff; caf\u00e9\rG0 X0\r\nM5\n','G1 X1']) {
    const bytes=new TextEncoder().encode(text), index=liveJob.indexJobBytes(bytes);
    index.starts.forEach((offset,i)=>assert.equal(liveJob.lineAtByte(index.starts,index.size,offset),i+1));
    assert.equal(liveJob.lineAtByte(index.starts,index.size,bytes.length),index.lines.length);
    for(const bad of [-1,NaN,Infinity,bytes.length+1,null,1.5]) assert.equal(liveJob.lineAtByte(index.starts,index.size,bad),null);
  }
  assert.throws(()=>liveJob.indexJobBytes(new Uint8Array([255])));
});
test('live tracker retains position across gaps and clears identity and disconnect', () => {
 const tracker=liveJob.createJobTracker();let input={key:'a',connected:true,status:'processing',move:null,read:900,size:1000};
 const update=patch=>tracker.update(input={...input,...patch});
 assert.deepEqual(update({}),{mode:'READ POSITION',offset:900});
 assert.deepEqual(update({move:10}),{mode:'LIVE',offset:10});
 assert.deepEqual(update({move:null}),{mode:'LAST POSITION',offset:10});
 assert.deepEqual(update({status:'paused'}),{mode:'PAUSED',offset:10});
 assert.deepEqual(update({status:'processing',move:0}),{mode:'LIVE',offset:0});
 assert.deepEqual(update({connected:false}),{mode:'DISCONNECTED',offset:null});
 assert.deepEqual(update({connected:true,move:null}),{mode:'READ POSITION',offset:900});
 update({move:20});assert.deepEqual(update({key:'b',move:null,read:null}),{mode:'UNAVAILABLE',offset:null});
 update({move:20});assert.deepEqual(update({status:'idle'}),{mode:'INACTIVE',offset:null});
});
test('legacy cancel policies require PAUSED',()=>{
 const action=profiles.normalizeProfile({actions:{'job.stop':{policy:{allowedStatuses:['processing','paused','pausing']}}}}).actions['job.stop'];
 for(const status of ['processing','pausing','resuming','idle']) assert.equal(policy.evaluateActionAvailability(true,action.policy,{connected:true,status,homedAxes:[],jobLoaded:true}).available,false);
 assert.equal(policy.evaluateActionAvailability(true,action.policy,{connected:true,status:'paused',homedAxes:[],jobLoaded:true}).available,true);
});

const jobDocument = await load('plugin/composables/controllerJobDocument.ts');
test('controller document cache deduplicates and rejects superseded downloads',async()=>{
 jobDocument.invalidateControllerDocument();
 const bytes=new TextEncoder().encode('G1 X1\r\nM5');let resolveOld,calls=0;
 const old=jobDocument.loadControllerDocument('old','a.g',bytes.length,()=>{calls++;return new Promise(resolve=>resolveOld=resolve);});
 const duplicate=jobDocument.loadControllerDocument('old','a.g',bytes.length,()=>{throw new Error('duplicate download');});
 assert.equal(old,duplicate);assert.equal(calls,1);
 const fresh=await jobDocument.loadControllerDocument('new','b.g',bytes.length,async()=>bytes.buffer);
 resolveOld(bytes.buffer);await assert.rejects(old,/changed/);assert.equal(jobDocument.controllerDocument.value,fresh);
 jobDocument.invalidateControllerDocument();assert.equal(jobDocument.controllerDocument.value,null);
 await assert.rejects(jobDocument.loadControllerDocument('bad','b.g',bytes.length+1,async()=>bytes.buffer),/size changed/);
});

const virtualSource = await load('plugin/domain/virtualSource.ts');
test('sparse Blob source spans CRLF boundaries, Unicode and virtual jumps',async()=>{
 const text=Array.from({length:1250},(_,i)=>`G1 X${i} ; \u0442\u0435\u0441\u0442`).join('\r\n');
 const source=await virtualSource.openVirtualSource(new Blob([text]));
 assert.equal(source.count,1250);assert.ok(source.indexBytes<1024);
 const rows=await source.rows(224,40);assert.equal(rows[0].number,224);assert.ok(rows[0].text.startsWith('G1 X223'));
 assert.equal(await source.lineAt(rows[0].offset),224);
 assert.equal(await source.lineAt(new Blob([text]).size),1250);
 const window=virtualSource.virtualWindow(223*30,600,1250);assert.ok(window.first<=223&&window.end>223);assert.ok(window.end-window.first<=160);
 const edge=';'+ 'x'.repeat(virtualSource.SOURCE_CHUNK-2)+'\r\nG1 X1';
 await assert.rejects(virtualSource.openVirtualSource(new Blob([edge])),/line exceeds/);
 const crlf=await virtualSource.openVirtualSource(new Blob(['G1\r\nM5\rG0\n']));
 assert.equal(crlf.count,3);assert.equal(await crlf.lineAt(3),1);assert.equal(await crlf.lineAt(4),2);
 const controller=new AbortController();controller.abort();await assert.rejects(virtualSource.openVirtualSource(new Blob(['G1']),controller.signal),/cancelled/);
});
test('large source indexing keeps sparse index small and reads bounded windows',async()=>{
 const line='G1 X1 Y2 Z3 ; synthetic preview only\n';
 const blob=new Blob(Array(1000000).fill(line));const begin=performance.now();
 const source=await virtualSource.openVirtualSource(blob);const rows=await source.rows(999950,50);
 assert.equal(source.count,1000000);assert.equal(rows.length,50);assert.ok(source.indexBytes<100000);
 console.log(JSON.stringify({fixtureBytes:blob.size,lines:source.count,indexBytes:source.indexBytes,indexMs:Math.round(performance.now()-begin),renderWindow:rows.length}));
});

test('job preparation uploads the original Blob without imposing the preview cap',async()=>{
 let uploaded;const blob=new Blob(['G1 X1\n',new Uint8Array(21*1024*1024)]);
 const domain=await load('plugin/domain/jobPreparation.ts');
 const prepare=domain.createJobPreparation({context:()=>({machine:'mock',connected:true,idle:true}),unique:()=> 'large-fixture',upload:async(path,payload)=>{uploaded=payload;},changed:()=>{}});
 await prepare.prepare('large.g',blob);assert.equal(uploaded,blob);assert.equal(prepare.current().phase,'ready');
});

const monitorSource = await load('plugin/domain/monitorSource.ts');
test('production source inspection is available before Start without claiming live identity',()=>{
 const choose=monitorSource.chooseMonitorSource;
 assert.equal(choose(false,'idle',true,false),'local');
 assert.equal(choose(false,'idle',true,true),'local');
 for(const status of ['processing','paused','pausing','resuming','changingTool']) {
  assert.equal(choose(false,status,true,false),'none');
  assert.equal(choose(false,status,true,true),'controller');
 }
 assert.equal(choose(false,'idle',false,false),'none');
 assert.equal(choose(true,'processing',true,false),'local');
});

test('machine utilities validate optional equipment and preserve old profiles', async () => {
 const u = await import(loadUrl(resolve(root, 'plugin/domain/machineUtilities.ts')));
 const defaults = u.normalizeMachineUtilities(undefined);
 assert.deepEqual(defaults.fans, []);
 assert.equal(defaults.showLight, false);
 assert.equal(defaults.enablePiPower, false);
 const pi = {source:'pi',index:1,label:'Pi CPU'};
 assert.equal(u.normalizeMachineUtilities({temperatures:[pi]}).temperatures[0].index,0);
 assert.throws(()=>u.normalizeMachineUtilities({temperatures:[pi,{...pi,index:2}]}),/duplicates SBC CPU/);

 assert.deepEqual(u.normalizeMachineUtilities({...defaults,brightnessLevels:[0,10,50,100]}).brightnessLevels,[0,10,50,100]);
 for(const levels of [[0,50,10,100],[0,10,10,100],[10,25,75,100],[0,10,50,101],[0,10,100]]) assert.throws(()=>u.normalizeMachineUtilities({...defaults,brightnessLevels:levels}));
 const config = u.normalizeMachineUtilities({...defaults, fans:[{index:2,label:'Exhaust'}], temperatures:[],showPower:false,showSbc:false});
 assert.equal(config.fans[0].index,2);
 assert.equal(config.temperatures.length,0);
 assert.throws(()=>u.normalizeMachineUtilities({...defaults,fans:[{index:0,label:'a'},{index:0,label:'b'}]}));
 assert.throws(()=>u.normalizeMachineUtilities({...defaults,fans:[{index:-1,label:'a'}]}));
 assert.throws(()=>u.normalizeMachineUtilities({...defaults,showPower:'false'}));
 assert.throws(()=>u.normalizeMachineUtilities({...defaults,parkMacro:'/macros/a.g\nM112'}));
 assert.equal(u.normalizeMachineUtilities({...defaults,parkMacro:'/macros/park.g'}).parkMacro,'/macros/park.g');
 assert.equal(u.telemetryNumber(null),null);
 assert.equal(u.telemetryNumber('0'),null);
 assert.equal(u.telemetryNumber(NaN),null);
 assert.equal(u.telemetryNumber(0),0);
});


test('reset spindle policy defaults to automatic, persists explicit operator mode and rejects invalid policies', () => {
  const legacy = { enabled: true, axes: [resetBinding] };
  assert.equal(profiles.normalizeProfile({ driverReset: legacy }).driverReset.spindleVerification, 'automatic');
  const operator = profiles.normalizeProfile({ driverReset: { ...legacy, spindleVerification: 'operator' } });
  assert.equal(profiles.normalizeProfile(JSON.parse(JSON.stringify(operator))).driverReset.spindleVerification, 'operator');
  for (const invalid of [null, false, '', 'disabled', ['operator'], {}]) {
    assert.throws(() => profiles.normalizeProfile({ driverReset: { ...legacy, spindleVerification: invalid } }), /spindleVerification/);
    assert.throws(() => resetDomain.assertResetSafeState(resetModel(), invalid, true), /policy/);
  }
});

test('automatic reset ignores only unconfigured spindle slots and retains unknown-data rejection', () => {
  const model = resetModel();
  model.spindles.push({ state: 'unconfigured', current: null });
  assert.doesNotThrow(() => resetDomain.assertResetAdmission(model, resetBinding, resetMapping));
  for (const slots of [[], [null], [{ state: 'unconfigured', current: null }], [{ state: 'stopped', current: null }], [{ current: 0 }]]) {
    model.spindles = slots;
    assert.throws(() => resetDomain.assertResetSafeState(model), /spindle outputs/);
  }
});

test('operator reset accepts absent telemetry only with fresh explicit confirmation and rejects known rotation', () => {
  const model = resetModel();
  delete model.spindles;
  for (const key of ['vfdConnected', 'vfdRunning', 'vfdActualRpm']) delete model.global[key];
  for (const confirmation of [undefined, false, 1, 'true']) {
    assert.throws(() => resetDomain.assertResetAdmission(model, resetBinding, resetMapping, 'operator', confirmation), /Confirm/);
  }
  assert.doesNotThrow(() => resetDomain.assertResetAdmission(model, resetBinding, resetMapping, 'operator', true));
  for (const mutate of [m => m.spindles = [{ state: 'forward', current: null }], m => m.spindles = [{ state: 'reverse', current: 0 }],
    m => m.spindles = [{ state: 'stopped', current: 10 }], m => m.global.vfdRunning = true,
    m => m.global.vfdActualRpm = 100, m => m.global.vfdActualRpm = -100]) {
    const rotating = structuredClone(model); mutate(rotating);
    assert.throws(() => resetDomain.assertResetAdmission(rotating, resetBinding, resetMapping, 'operator', true), /rotation/);
  }
  model.state.status = 'processing';
  assert.throws(() => resetDomain.assertResetAdmission(model, resetBinding, resetMapping, 'operator', true), /idle/);
});

test('operator reset dispatch requires confirmation on every attempt and still verifies correlated outcome', async () => {
  await withResetTransport(async profile => {
    profile.driverReset.spindleVerification = 'operator';
    let outcome = true;
    globalThis.fetch = async () => ({ ok: true, json: async () => {
      const model = resetModel(); delete model.spindles;
      for (const key of ['vfdConnected', 'vfdRunning', 'vfdActualRpm']) delete model.global[key];
      if (machine.calls.length) {
        model.boards[0].drivers[1].status = 0;
        Object.assign(model.global, { yf1: false, yh: true, cncResetAxis: 'Y', cncResetOutcome: outcome ? 'success' : 'failed',
          cncResetOperation: Number(machine.calls.at(-1)[0].match(/ R(\d+)$/)[1]) });
        model.state.upTime = 101;
      }
      return model;
    }});
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /Confirm/);
    assert.equal(machine.calls.length, 0);
    assert.match(await resetAdapter.requestDriverReset('Y', true), /reset readback clear/);
    assert.equal(machine.calls.length, 1);
    assert.match(machine.calls[0][0], / S1 R\d+$/);
    machine.calls = [];
    await assert.rejects(resetAdapter.requestDriverReset('Y'), /Confirm/);
    assert.equal(machine.calls.length, 0);
    outcome = false;
    await assert.rejects(resetAdapter.requestDriverReset('Y', true), /Reset not verified/);
    assert.equal(machine.calls.length, 1);
  });
});

test('operator policy cannot bypass fresh alarm, assignment, mapping, idle or known-rotation checks before M98', async () => {
  for (const mutate of [m => m.state.status = 'processing', m => m.boards[0].drivers[1].status = 0,
    m => m.boards[0].drivers[2].status = null, m => m.move.axes[1].drivers = ['0.0', '0.2'],
    m => delete m.global.yh, m => m.global.vfdRunning = true]) {
    await withResetTransport(async profile => {
      profile.driverReset.spindleVerification = 'operator';
      globalThis.fetch = async () => { const model = resetModel(); mutate(model); return { ok: true, json: async () => model }; };
      await assert.rejects(resetAdapter.requestDriverReset('Y', true));
      assert.equal(machine.calls.length, 0);
    });
  }
});

test('reset policy changes during fresh snapshot acquisition reject before dispatch', async () => {
  await withResetTransport(async profile => {
    profile.driverReset.spindleVerification = 'operator';
    globalThis.fetch = async () => {
      const model = resetModel(); profile.driverReset.spindleVerification = 'automatic';
      return { ok: true, json: async () => model };
    };
    await assert.rejects(resetAdapter.requestDriverReset('Y', true), /configuration changed/);
    assert.equal(machine.calls.length, 0);
  });
});


test('reset macro parameters retain legacy automatic syntax and convey only explicit operator policy', () => {
  const binding = { ...resetBinding, macro: '0:/macros/mock-reset-y.g' };
  assert.equal(resetDomain.driverResetCode(binding, 123), 'M98 P"0:/macros/mock-reset-y.g" R123');
  assert.equal(resetDomain.driverResetCode(binding, 123, 'operator'), 'M98 P"0:/macros/mock-reset-y.g" S1 R123');
  assert.throws(() => resetDomain.driverResetCode(binding, 123, 'disabled'), /policy/);
});


const emergencyDomain = await load('plugin/domain/driverEmergency.ts');
const controllerRecovery = await load('plugin/infrastructure/dwc/controllerRecoveryAdapter.ts');
const activity = await load('plugin/composables/recoveryActivity.ts');
function emergencyFixture(status = 'halted', uptime = 100) {
  return { state: {status, upTime: uptime}, move: {axes: [
    {letter:'A',drivers:['0.4']},{letter:'Y',drivers:['0.1','0.2']},
    {letter:'X',drivers:['0.0']},{letter:'Z',drivers:['0.3']}]},
    boards:[{canAddress:null,drivers:Array.from({length:5},()=>({status:0}))}],
    global:{mdFaultPolicyVersion:2,mdFaultResponse:'emergency',mdFaultStopEnabled:true} };
}
test('controller fault evidence identifies every axis and paired Y by letter, without inventing partner alarms', () => {
  for (const [driver, label] of [[0,'X'],[1,'Y1'],[2,'Y2'],[3,'Z'],[4,'A']]) {
    const model=emergencyFixture(); model.boards[0].drivers[driver].status=512;
    assert.deepEqual(emergencyDomain.faultEvidence(model).map(item=>item.label),[label]);
    Object.assign(model.global,{mdFaultValid:true,mdFaultBoard:0,mdFaultDriver:driver,mdFaultCount:3});
    model.boards[0].drivers[driver].status=undefined;
    const event=emergencyDomain.faultEvidence(model);
    assert.equal(event[0].source,'controller-event'); assert.equal(event[0].sequence,3);
    assert.equal(emergencyDomain.mergeFaultEvidence(event,[])[0].label,label);
  }
  for (const value of [undefined,null,NaN,1]) {
    const model=emergencyFixture(); model.boards[0].drivers[0].status=value;
    assert.deepEqual(emergencyDomain.faultEvidence(model),[]);
  }
});
test('shared controller policy defaults enabled, requires actual boolean/version and a top-level startup call', () => {
  const d=emergencyDomain;
  assert.equal(d.policyCode(true),readFileSync(resolve(root,'plugin/controller/milldeck-driver-policy.g'),'utf8').replace(/\r\n/g,'\n'));
  assert.equal(d.policyEnabled({global:{mdFaultStopEnabled:'false',mdFaultPolicyVersion:1}}),null);
  assert.equal(d.policyEnabled(emergencyFixture()),true);
  assert.equal(d.startupLoadsPolicy('M98 P"0:/sys/milldeck-driver-policy.g" ; startup'),true);
  for (const text of ['; M98 P"0:/sys/milldeck-driver-policy.g"','if false\n  M98 P"0:/sys/milldeck-driver-policy.g"','M98 P"0:/sys/other.g"']) assert.equal(d.startupLoadsPolicy(text),false);
});
test('controller restart requires explicit confirmation and fresh HALTED; lower uptime and IDLE verify only restart', () => {
  const d=emergencyDomain,before=emergencyFixture();
  d.assertRecoveryAdmission(before,true);
  for (const model of [emergencyFixture('idle'),{state:{status:'halted'}},emergencyFixture('processing')]) assert.throws(()=>d.assertRecoveryAdmission(model,true));
  assert.throws(()=>d.assertRecoveryAdmission(before,false));
  d.assertRestartOutcome(before,emergencyFixture('idle',1));
  for (const after of [emergencyFixture('idle',100),emergencyFixture('idle',101),emergencyFixture('halted',1),{state:{status:'idle'}}]) assert.throws(()=>d.assertRestartOutcome(before,after));
  const after=emergencyFixture('idle',1);after.boards[0].drivers[2].status=512;
  assert.throws(()=>d.assertRestartOutcome(before,after),/fault remains/);
});
async function withEmergencyTransport(run) {
  const keys=['fetch','location']; const globals=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
  const saved={...machine};
  Object.assign(machine,{connector:{hostname:'test.local'},isSbcMode:true,isConnected:true,isConnecting:false,isReconnecting:false,isDisconnecting:false,model:emergencyFixture(),calls:[],reply:''});
  globalThis.location={host:'test.local',protocol:'http:'};
  globalThis.fetch=async()=>({ok:true,json:async()=>emergencyFixture(machine.calls.length?'idle':'halted',machine.calls.length?1:100)});
  try {await run();}finally {Object.assign(globalThis,globals);Object.assign(machine,saved);activity.controllerRecoveryInProgress.value=false;activity.resetInProgress.value=false;}
}
test('controller recovery dispatches exactly M999 once, never Home, Resume, spindle or individual reset',async()=>{
  await withEmergencyTransport(async()=>{
    assert.match(await controllerRecovery.recoverController(true),/HOME \/ SQUARE REQUIRED/);
    assert.deepEqual(machine.calls.map(call=>call[0]),['M999']);
    assert.equal(activity.controllerRecoveryInProgress.value,false);
  });
});
test('controller recovery rejects confirmation, session, origin, state and concurrent-operation failures before dispatch',async()=>{
  for (const fail of ['confirmation','state','session','origin','reset','recovery','cached-state']) await withEmergencyTransport(async()=>{
    if(fail==='state') globalThis.fetch=async()=>({ok:true,json:async()=>emergencyFixture('processing')});
    if(fail==='session') globalThis.fetch=async()=>{machine.connector={hostname:'test.local'};return {ok:true,json:async()=>emergencyFixture()};};
    if(fail==='origin') machine.connector={hostname:'other.invalid'};
    if(fail==='reset') activity.resetInProgress.value=true;
    if(fail==='recovery') activity.controllerRecoveryInProgress.value=true;
    if(fail==='cached-state') machine.model.state.status='processing';
    await assert.rejects(controllerRecovery.recoverController(fail!=='confirmation'));
    assert.equal(machine.calls.length,0);
  });
});
test('explicit restart error never triggers retry and leaves recovery gate released',async()=>{
  await withEmergencyTransport(async()=>{
    machine.reply='Error: restart rejected';
    await assert.rejects(controllerRecovery.recoverController(true),/restart rejected/);
    assert.equal(machine.calls.length,1);assert.equal(activity.controllerRecoveryInProgress.value,false);
  });
});
test('controller setup stays unverified when any installed companion, startup or runtime input differs',async()=>{
  for (const fail of ['none','handler','policy','startup','runtime']) await withEmergencyTransport(async()=>{
    globalThis.fetch=async()=>({ok:true,json:async()=>{const model=emergencyFixture('idle');if(fail==='runtime') model.global.mdFaultStopEnabled='true';return model;}});
    machine.download=async({filename})=>filename.endsWith('config.g')?(fail==='startup'?'; missing':'M98 P"0:/sys/milldeck-driver-policy.g"'):
      filename===emergencyDomain.HANDLER_PATH?(fail==='handler'?'; modified':readFileSync(resolve(root,'plugin/controller/driver-error.g'),'utf8')):
      (fail==='policy'?'; modified':emergencyDomain.policyCode(true));
    await controllerRecovery.refreshEmergencyPolicy();
    assert.equal(controllerRecovery.emergencyPolicy.value.verified,fail==='none');
    assert.equal(machine.calls.length,0);
  });
});
test('experimental recovery defaults off, preserves existing bindings and rejects opt-out during snapshot read',async()=>{
  assert.equal(profiles.normalizeProfile({}).experimentalDriverRecovery,false);
  await withResetTransport(async profile=>{
    profile.experimentalDriverRecovery=false;
    await assert.rejects(resetAdapter.requestDriverReset('Y',true),/Experimental/);
    assert.equal(profile.driverReset.axes.length,1);assert.equal(machine.calls.length,0);
    profile.experimentalDriverRecovery=true;
    globalThis.fetch=async()=>{profile.experimentalDriverRecovery=false;return {ok:true,json:async()=>resetModel()};};
    await assert.rejects(resetAdapter.requestDriverReset('Y',true),/configuration changed/);assert.equal(machine.calls.length,0);
  });
});


test('shared policy application writes and reads exact file, sends only explicit policy macro and verifies runtime',async()=>{
  await withEmergencyTransport(async()=>{
    let enabled=true,saved=emergencyDomain.policyCode(true);
    globalThis.fetch=async()=>({ok:true,json:async()=>{const model=emergencyFixture('idle');model.global.mdFaultStopEnabled=enabled;model.global.mdFaultResponse=enabled?'emergency':'experimental';return model;}});
    machine.download=async({filename})=>filename.endsWith('config.g')?'M98 P"0:/sys/milldeck-driver-policy.g"':filename===emergencyDomain.HANDLER_PATH?readFileSync(resolve(root,'plugin/controller/driver-error.g'),'utf8'):saved;
    machine.upload=async({filename,content})=>{assert.equal(filename,emergencyDomain.POLICY_PATH);saved=await content.text();};
    machine.sendCode=async(code)=>{machine.calls.push([code]);enabled=false;return '';};
    await controllerRecovery.saveEmergencyPolicy(false,true);
    assert.deepEqual(machine.calls.map(call=>call[0]),['M98 P"0:/sys/milldeck-driver-policy.g"']);
    assert.equal(saved,emergencyDomain.policyCode(false));assert.equal(controllerRecovery.emergencyPolicy.value.enabled,false);
  });
});
test('policy application rejects unconfirmed, unverified, non-IDLE and corrupt readback without dispatch',async()=>{
  for (const fail of ['confirmation','handler','state','readback']) await withEmergencyTransport(async()=>{
    let written=false;
    globalThis.fetch=async()=>({ok:true,json:async()=>emergencyFixture(fail==='state'?'processing':'idle')});
    machine.download=async({filename})=>filename.endsWith('config.g')?'M98 P"0:/sys/milldeck-driver-policy.g"':filename===emergencyDomain.HANDLER_PATH?(fail==='handler'?'bad':readFileSync(resolve(root,'plugin/controller/driver-error.g'),'utf8')):(written?'corrupt':emergencyDomain.policyCode(true));
    machine.upload=async()=>{written=true;};
    await assert.rejects(controllerRecovery.saveEmergencyPolicy(false,fail!=='confirmation'));
    assert.equal(machine.calls.length,0);assert.equal(written,fail==='readback');
  });
});


test('driver display defaults on for a new browser and preserves saved off', async()=>{
 const old=globalThis.localStorage;
 try{for(const [i,value,expected] of [[0,null,true],[1,'false',false],[2,'true',true]]){
 globalThis.localStorage={getItem:key=>key==='dwccnc.builtInDriverMonitoring.v1'?value:null,setItem(){}};
 const display=await load('plugin/composables/useStatusDisplay.ts','display-default-'+i);
 assert.equal(display.builtInDriverMonitoring.value,expected);
 }}finally{globalThis.localStorage=old;}
});
const setupDomain=await load('plugin/domain/controllerSetup.ts');
const setupAdapter=await load('plugin/infrastructure/dwc/controllerSetupAdapter.ts');
const managedHandler=readFileSync(resolve(root,'plugin/controller/driver-error.g'),'utf8');
test('setup paths reject traversal, injection and reserved policy files',()=>{
 for(const path of ['0:/sys/../config.g','0:/sys/a.g\nM112','0:/macros/x.g" R1','http://host/x.g','0:/sys/config.g','0:/sys/driver-error.g','0:/sys/DAEMON.g','0:/sys/homeY.g','0:/sys/bed.g','0:/sys/pause.g','0:/sys/trigger0.g'])assert.throws(()=>setupDomain.validatePolicyPath(path));
 const path='0:/macros/My Machine/fault-policy.g', startup='; original\r\n';
 const plan=setupDomain.makeSetupPlan({handler:'; custom',policy:emergencyDomain.policyCode(false),startup},managedHandler,path);
 assert.equal(plan.replacesCustom,true);assert.equal(plan.files.at(-1).path,emergencyDomain.HANDLER_PATH);
 assert(plan.files.find(file=>file.path==='0:/sys/config.g').after.startsWith(startup));
 assert(!plan.files.some(file=>file.path===path));
});
async function withSetupTransport(run){await withEmergencyTransport(async()=>{
 machine.model=emergencyFixture('idle');globalThis.fetch=async()=>({ok:true,json:async()=>structuredClone(machine.model)});
 const fs=new Map([[emergencyDomain.HANDLER_PATH,'; existing custom handler\n'],['0:/sys/config.g','; synthetic startup\n']]),writes=[];
 machine.download=async({filename})=>{if(!fs.has(filename))throw new Error('File '+filename+' not found');return fs.get(filename);};
 machine.upload=async({filename,content})=>{writes.push(filename);fs.set(filename,await content.text());};
 machine.sendCode=async(code)=>{machine.calls.push([code]);const policy=fs.get(code.match(/P"([^"]+)"/)[1]);machine.model.global.mdFaultStopEnabled=!policy.includes('= false');machine.model.global.mdFaultResponse=emergencyDomain.policyFileResponse(policy);machine.model.global.mdFaultPolicyVersion=2;return '';};
 await run({fs,writes});
});}

test('custom setup checks arbitrary macro without managed files or any writes or commands',async()=>{
 await withSetupTransport(async({fs,writes})=>{
 const path='0:/macros/My Machine/fault.g';fs.set(path,'M112\n');
 assert.match(await setupAdapter.inspectCustomSetup(path),/linkage not established/);
 fs.set(emergencyDomain.HANDLER_PATH,'M98 P"'+path+'" B{param.B} D{param.D} P{param.P}\n');
 assert.match(await setupAdapter.inspectCustomSetup(path),/execution is not proven/);
 assert.deepEqual(writes,[]);assert.deepEqual(machine.calls,[]);
 });
});
test('managed install backs up original files before connecting handler and never sends G-code',async()=>{
 await withSetupTransport(async({fs,writes})=>{
 const original=new Map(fs),path='0:/macros/fault-policy.g';let plan=await setupAdapter.inspectManagedSetup(path);
 await assert.rejects(setupAdapter.installManagedSetup(plan,true,false),/custom handler/);assert.deepEqual(writes,[]);
 plan=await setupAdapter.inspectManagedSetup(path);const backups=await setupAdapter.installManagedSetup(plan,true,true);
 assert.equal(backups.length,2);assert.deepEqual(writes.slice(0,2),backups);
 for(const content of original.values())assert(backups.some(path=>fs.get(path)===content));
 assert.equal(writes.at(-1),emergencyDomain.HANDLER_PATH);assert.equal(fs.get(path),emergencyDomain.policyCode(true));
 assert.equal(fs.get(emergencyDomain.HANDLER_PATH),managedHandler);assert(fs.get('0:/sys/config.g').startsWith(original.get('0:/sys/config.g')));
 assert.deepEqual(machine.calls,[]);await assert.rejects(setupAdapter.installManagedSetup(plan,true,true),/Plan missing/);
 });
});
test('installer rejects unconfirmed, changed plan/files/session, restart and non-IDLE before writes',async()=>{
 for(const fail of ['confirmation','plan','files','session','restart','state'])await withSetupTransport(async({fs,writes})=>{
 const plan=await setupAdapter.inspectManagedSetup();
 if(fail==='plan')plan.files[0].after+='\nM112';if(fail==='files')fs.set('0:/sys/config.g','; concurrent edit');
 if(fail==='session')machine.connector={hostname:'test.local'};if(fail==='restart')machine.model.state.upTime=1;
 if(fail==='state')machine.model.state.status='processing';
 await assert.rejects(setupAdapter.installManagedSetup(plan,fail!=='confirmation',true));
 assert.deepEqual(writes,[]);assert.deepEqual(machine.calls,[]);
 });
});
test('backup failure preserves active files; partial installation never auto-activates',async()=>{
 for(const fail of ['backup','partial'])await withSetupTransport(async({fs,writes})=>{
 const original=new Map(fs),plan=await setupAdapter.inspectManagedSetup();
 machine.upload=async({filename,content})=>{writes.push(filename);if(fail==='backup'&&filename.includes('milldeck-backup-'))throw Error('synthetic backup failure');fs.set(filename,fail==='partial'&&filename===emergencyDomain.POLICY_PATH?'corrupt':await content.text());};
 await assert.rejects(setupAdapter.installManagedSetup(plan,true,true),fail==='backup'?/backup failure/:/Installation incomplete/);
 for(const [path,content]of original)assert.equal(fs.get(path),content);
 assert.deepEqual(machine.calls,[]);assert.equal(activity.controllerRecoveryInProgress.value,false);
 });
});
test('access failures are never treated as missing files safe to replace',async()=>{
 await withSetupTransport(async({writes})=>{machine.download=async()=>{throw Error('Access denied');};
 await assert.rejects(setupAdapter.inspectManagedSetup(),/Access denied/);assert.deepEqual(writes,[]);});
});
test('managed activation is separate and sends exactly the chosen policy M98 after checks',async()=>{
 await withSetupTransport(async()=>{
 const path='0:/macros/fault-policy.g',plan=await setupAdapter.inspectManagedSetup(path);
 await setupAdapter.installManagedSetup(plan,true,true);
 await assert.rejects(setupAdapter.activateManagedSetup(path,false),/confirmation/);assert.deepEqual(machine.calls,[]);
 await setupAdapter.activateManagedSetup(path,true);
 assert.deepEqual(machine.calls.map(call=>call[0]),['M98 P"'+path+'"']);assert.equal(controllerRecovery.emergencyPolicy.value.verified,true);
 });
});
test('activation rejects wrong handler, missing startup and non-IDLE before any commands',async()=>{
 for(const fail of ['handler','startup','state'])await withSetupTransport(async({fs})=>{
 fs.set(emergencyDomain.HANDLER_PATH,managedHandler);fs.set(emergencyDomain.POLICY_PATH,emergencyDomain.policyCode(true));
 fs.set('0:/sys/config.g','M98 P"'+emergencyDomain.POLICY_PATH+'"\n');
 if(fail==='handler')fs.set(emergencyDomain.HANDLER_PATH,'; unrelated');if(fail==='startup')fs.set('0:/sys/config.g','; no startup');if(fail==='state')machine.model.state.status='processing';
 await assert.rejects(setupAdapter.activateManagedSetup(emergencyDomain.POLICY_PATH,true));assert.deepEqual(machine.calls,[]);
 });
});

test('managed setup never overwrites an existing unrelated macro selected as policy',async()=>{
 await withSetupTransport(async({fs,writes})=>{
  const path='0:/macros/user-recovery.g',code='M98 P"0:/macros/reviewed-operation.g"\n';fs.set(path,code);
  await assert.rejects(setupAdapter.inspectManagedSetup(path),/not a MillDeck policy/);
  assert.equal(fs.get(path),code);assert.deepEqual(writes,[]);assert.deepEqual(machine.calls,[]);
 });
});

test('protocol v2 separates monitor and experimental and never migrates v1 OFF to monitor',()=>{
 for(const mode of ['monitor','emergency','experimental']){
  const m=emergencyFixture();m.global.mdFaultResponse=mode;m.global.mdFaultStopEnabled=mode==='emergency';
  assert.equal(emergencyDomain.policyResponse(m),mode);assert.equal(emergencyDomain.policyFileResponse(emergencyDomain.policyCode(mode)),mode);
  assert.equal(emergencyDomain.manualRecoveryPermitted(m),mode==='experimental');
  m.global.mdFaultStopEnabled=!m.global.mdFaultStopEnabled;assert.equal(emergencyDomain.policyResponse(m),null);assert.equal(emergencyDomain.manualRecoveryPermitted(m),false);
 }
 assert.equal(emergencyDomain.policyFileResponse(emergencyDomain.legacyPolicyCode(false)),'experimental');
 assert.equal(emergencyDomain.policyFileResponse(emergencyDomain.legacyPolicyCode(true)),'emergency');
 const migrated=setupDomain.makeSetupPlan({handler:managedHandler,policy:emergencyDomain.legacyPolicyCode(false),startup:'M98 P"'+emergencyDomain.POLICY_PATH+'"\n'},managedHandler);
 assert.equal(migrated.files.find(f=>f.path===emergencyDomain.POLICY_PATH).after,emergencyDomain.policyCode('experimental'));
});
test('explicit response changes send only policy M98 and verify all three distinct responses',async()=>{
 for(const mode of ['monitor','experimental','emergency'])await withSetupTransport(async({fs})=>{
  fs.set(emergencyDomain.HANDLER_PATH,managedHandler);fs.set(emergencyDomain.POLICY_PATH,emergencyDomain.policyCode('emergency'));fs.set('0:/sys/config.g','M98 P"'+emergencyDomain.POLICY_PATH+'"\n');
  await controllerRecovery.saveFaultResponse(mode,true);
  assert.equal(controllerRecovery.emergencyPolicy.value.response,mode);
  assert.deepEqual(machine.calls.map(c=>c[0]),['M98 P"'+emergencyDomain.POLICY_PATH+'"']);
 });
});
test('v2 non-experimental policies reject manual reset before M98 despite valid profile bindings',async()=>{
 for(const mode of ['monitor','emergency','invalid'])await withResetTransport(async()=>{
  globalThis.fetch=async()=>{const m=resetModel();Object.assign(m.global,{mdFaultPolicyVersion:2,mdFaultResponse:mode,mdFaultStopEnabled:mode==='emergency'});return {ok:true,json:async()=>m};};
  await assert.rejects(resetAdapter.requestDriverReset('Y',true),/Experimental recovery mode/);assert.equal(machine.calls.length,0);
 });
});

test('v2 Experimental retains validated paired-Y reset and correlated post-reset readback',async()=>{
 await withResetTransport(async()=>{
  let reads=0;
  globalThis.fetch=async()=>({ok:true,json:async()=>{
   const m=resetModel();Object.assign(m.global,{mdFaultPolicyVersion:2,mdFaultResponse:'experimental',mdFaultStopEnabled:false});
   if(reads++>0){const token=Number(machine.calls.at(-1)[0].match(/ R(\d+)$/)[1]);m.boards[0].drivers[1].status=0;Object.assign(m.global,{yf1:false,yh:true,cncResetOperation:token,cncResetAxis:'Y',cncResetOutcome:'success'});m.state.upTime=101;}return m;
  }});
  assert.match(await resetAdapter.requestDriverReset('Y',true),/Home \/ square Y/);assert.equal(machine.calls.length,1);assert.match(machine.calls[0][0],/^M98 /);
 });
});


test('Off restoration backs up current handler, preserves other files and sends no commands',async()=>{
 await withSetupTransport(async({fs,writes})=>{
  const path='0:/sys/previous-handler.g',previous='; operator reviewed previous handler\nM25\n';fs.set(path,previous);fs.set(emergencyDomain.HANDLER_PATH,managedHandler);
  const startup=fs.get('0:/sys/config.g');const plan=await setupAdapter.inspectHandlerRestore(path);
  const backup=await setupAdapter.restorePreviousHandler(plan,true);
  assert.equal(fs.get(backup),managedHandler);assert.equal(fs.get(emergencyDomain.HANDLER_PATH),previous);
  assert.deepEqual(writes,[backup,emergencyDomain.HANDLER_PATH]);assert.equal(fs.get('0:/sys/config.g'),startup);assert.deepEqual(machine.calls,[]);
  await assert.rejects(setupAdapter.restorePreviousHandler(plan,true),/plan missing/);
 });
});
test('Off restoration rejects missing consent, changed files/plan/session and non-IDLE without writes',async()=>{
 for(const fail of ['confirmation','plan','files','session','restart','state'])await withSetupTransport(async({fs,writes})=>{
  const path='0:/sys/previous-handler.g';fs.set(path,'; previous\nM25\n');const plan=await setupAdapter.inspectHandlerRestore(path);
  if(fail==='plan')plan.previous+='M112\n';if(fail==='files')fs.set(path,'; changed');
  if(fail==='session')machine.connector={hostname:'other.local'};if(fail==='restart')machine.model.state.upTime=1;if(fail==='state')machine.model.state.status='processing';
  await assert.rejects(setupAdapter.restorePreviousHandler(plan,fail!=='confirmation'));assert.deepEqual(writes,[]);assert.deepEqual(machine.calls,[]);
 });
});
test('Off restoration refuses current/MillDeck or missing backup and preserves active handler on backup failure',async()=>{
 await withSetupTransport(async({fs,writes})=>{
  const path='0:/sys/previous-handler.g';await assert.rejects(setupAdapter.inspectHandlerRestore(emergencyDomain.HANDLER_PATH));await assert.rejects(setupAdapter.inspectHandlerRestore(path));
  fs.set(path,managedHandler);await assert.rejects(setupAdapter.inspectHandlerRestore(path));fs.set(path,'; previous\nM25\n');const original=fs.get(emergencyDomain.HANDLER_PATH),plan=await setupAdapter.inspectHandlerRestore(path);
  machine.upload=async()=>{throw Error('backup failure');};await assert.rejects(setupAdapter.restorePreviousHandler(plan,true),/backup failure/);
  assert.equal(fs.get(emergencyDomain.HANDLER_PATH),original);assert.deepEqual(writes,[]);assert.deepEqual(machine.calls,[]);
 });
});


const temperatureAdapter=await load('plugin/infrastructure/dwc/temperatureAdapter.ts');
async function withTemperatureTransport(run){
 const saved={connector:machine.connector,model:machine.model,isSbcMode:machine.isSbcMode};
 const sensor=(name,state,lastReading)=>({name,state,lastReading,update(patch){assert.deepEqual(Object.keys(patch),['state']);Object.assign(this,patch);}});
 try{machine.model={sensors:{analog:[sensor('MCU','ok',38),sensor('PSU','notReady',31)]}};machine.isSbcMode=true;machine.connector={request:async()=>({sensors:{analog:[{name:'MCU',state:'ok'},{name:'PSU',state:'ok',lastReading:29}]}})};await run();}
 finally{Object.assign(machine,saved);}
}
test('temperature refresh repairs stale startup state only for selected sensors and preserves streamed readings',async()=>{
 await withTemperatureTransport(async()=>{const calls=[];const request=machine.connector.request;machine.connector.request=async(...args)=>{calls.push(args);return request();};
 const retry=await temperatureAdapter.refreshTemperatureStates([1,1],new AbortController().signal);
 assert.equal(retry,false);assert.equal(machine.model.sensors.analog[1].state,'ok');assert.equal(machine.model.sensors.analog[1].lastReading,31);assert.equal(machine.model.sensors.analog[0].lastReading,38);assert.equal(calls.length,1);assert.equal(calls[0][0],'GET');assert.equal(calls[0][1],'machine/status');assert.equal(calls[0][9],0);
 });
});
test('temperature refresh preserves real faults and requests bounded startup retry only for notReady',async()=>{
 for(const state of ['notReady','openCircuit','shortCircuit','ok'])await withTemperatureTransport(async()=>{machine.connector.request=async()=>({sensors:{analog:[null,{name:'PSU',state}]}});assert.equal(await temperatureAdapter.refreshTemperatureStates([1],new AbortController().signal),state==='notReady');assert.equal(machine.model.sensors.analog[1].state,state);});
});
test('temperature refresh rejects old session, cancelled response, changed identity and newer stream state',async()=>{
 for(const fail of ['connection','cancel','identity','stream'])await withTemperatureTransport(async()=>{
  const controller=new AbortController(),original=machine.model.sensors.analog[1];
  machine.connector.request=async()=>{if(fail==='connection')machine.connector={};if(fail==='cancel')controller.abort();if(fail==='identity')original.name='Other';if(fail==='stream')original.state='openCircuit';return {sensors:{analog:[null,{name:'PSU',state:'ok'}]}};};
  await temperatureAdapter.refreshTemperatureStates([1],controller.signal);assert.equal(original.state,fail==='stream'?'openCircuit':'notReady');
 });
});
test('temperature refresh uses standalone analog query, skips empty selection and rejects missing payload',async()=>{
 await withTemperatureTransport(async()=>{let calls=0;machine.isSbcMode=false;machine.connector.request=async(method,path,params)=>{calls++;assert.equal(method,'GET');assert.equal(path,'rr_model');assert.deepEqual(params,{key:'sensors.analog',flags:'d99'});return {result:[null,{name:'PSU',state:'ok'}]};};
 await temperatureAdapter.refreshTemperatureStates([],new AbortController().signal);assert.equal(calls,0);await temperatureAdapter.refreshTemperatureStates([1],new AbortController().signal);assert.equal(calls,1);
 machine.connector.request=async()=>({});await assert.rejects(temperatureAdapter.refreshTemperatureStates([1],new AbortController().signal),/no analog/);
 });
});

test('Machine temperature lifecycle refreshes on entry/reconnect, retries at most twice and cancels on exit',async()=>{
 const page=readFileSync(resolve(root,'plugin/components/MachineUtilitiesPage.vue'),'utf8');
 const block=page.slice(page.indexOf('let temperatureRequest:'),page.indexOf('const eventDialog ='));
 const js=ts.transpileModule(block,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 const m=vue.reactive({connector:{},isConnecting:false,isReconnecting:false,isDisconnecting:false,model:{sensors:{analog:[{name:'PSU'}]}}}),state={connected:vue.ref(true)},settings={value:{temperatures:[{source:'analog',index:0}]}};
 const timers=new Map(),signals=[];let cleanup;
 const flush=async()=>{await vue.nextTick();await Promise.resolve();await Promise.resolve();};
 const scope=vue.effectScope();scope.run(()=>new Function('watch','machine','state','settings','LAB_MODE','onBeforeUnmount','refreshTemperatureStates','recordDiagnostic','setTimeout','clearTimeout',js)(vue.watch,m,state,settings,false,cb=>cleanup=cb,async(indices,signal)=>{assert.deepEqual(indices,[0]);signals.push(signal);return true;},()=>{},cb=>{const id=timers.size+1;timers.set(id,cb);return id;},id=>timers.delete(id)));
 await flush();assert.equal(signals.length,1);
 for(let i=0;i<2;i++){const [id,cb]=timers.entries().next().value;timers.delete(id);cb();await flush();}
 assert.equal(signals.length,3);assert.equal(timers.size,0);
 m.isReconnecting=true;await flush();assert(signals[0].aborted);assert.equal(signals.length,3);
 m.isReconnecting=false;await flush();assert.equal(signals.length,4);
 cleanup();scope.stop();assert(signals[3].aborted);assert.equal(timers.size,0);
});


test('optional MillDeck startup redirects root only and preserves explicit deep links',async()=>{
 const {startupDestination}=await load('plugin/composables/useStartupPage.ts');
 assert.equal(startupDestination(false,'http://example.test/','http://example.test/'),null);
 assert.equal(startupDestination(true,'http://example.test/?dwccncLab=1','http://example.test/?dwccncLab=1'),'/Plugins/DWCCNC?dwccncLab=1');
 for(const path of ['/Settings/dwc-cnc','/Console','/Jobs','/Plugins/DWCCNC','/#anchor'])assert.equal(startupDestination(true,'http://example.test'+path,'http://example.test'+path),null);
 assert.equal(startupDestination(true,'http://example.test/','http://example.test/Console'),null);
});
test('MillDeck startup preference defaults off and persists independently of the profile',async()=>{
 const old=globalThis.localStorage;
 try{for(const value of [null,'false','true']){
 const saved=new Map(value===null?[]:[['dwccnc.openOnStartup.v1',value]]);globalThis.localStorage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};
 const module=await load('plugin/composables/useStartupPage.ts','startup-'+value);assert.equal(module.openOnStartup.value,value==='true');module.setOpenOnStartup(true);assert.equal(saved.get('dwccnc.openOnStartup.v1'),'true');module.setOpenOnStartup(false);assert.equal(saved.get('dwccnc.openOnStartup.v1'),'false');
 }}finally{globalThis.localStorage=old;}
});
