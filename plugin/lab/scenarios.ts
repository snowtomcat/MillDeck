import type { AxisSnapshot } from "../domain/cncState";
import type { CncLabScenario } from "./types";
import type { DriverFaultSettings } from "../domain/driverFault";

// Synthetic paired axis, deliberately independent of private machine mappings.
const faultSettings: DriverFaultSettings = { enabled: true, freshGlobal: "sampleValid", heartbeatGlobal: "sampleBeat", maxAgeMs: 3000, axes: [{ axis: "Y", rehomeGlobal: "needsHome",
  drivers: [{ board: 0, driver: 0, latchedGlobal: "eventA" }, { board: 0, driver: 1, latchedGlobal: "eventB" }] }] };
function faultFixture(statuses: Array<number | null>, latch: boolean | null, rehome: boolean | null, valid = true) {
  return { settings: faultSettings, model: { boards: [{ drivers: statuses.map(status => ({ status })) }],
    global: new Map<string, unknown>([["sampleValid", valid], ["sampleBeat", 1], ["eventA", false], ["eventB", latch], ["needsHome", rehome]]) } };
}

const baseAxes = (homed = true): AxisSnapshot[] => [
  { letter: "X", homed, visible: true, workPosition: 125.4, machinePosition: 245.4 },
  { letter: "Y", homed, visible: true, workPosition: 48.25, machinePosition: 168.25 },
  { letter: "Z", homed, visible: true, workPosition: -2.125, machinePosition: 82.875 },
  { letter: "A", homed, visible: true, workPosition: 0, machinePosition: 0 },
];

const base: CncLabScenario = {
  id: "idle-ready",
  label: "Idle / ready",
  description: "Connected, homed CNC at G54 with no active job.",
  connected: true,
  machineStatus: "IDLE",
  workplaceNumber: 0,
  axes: baseAxes(),
  spindle: { state: "STOPPED", rpm: 0 },
  probe: { state: "OPEN", raw: 1000 },
  coolant: "OFF",
  feed: { programMmMin: 800, overridePercent: 100 },
  job: { fileName: null, progress: null },
  messages: [],
};

function scenario(overrides: Partial<CncLabScenario> & Pick<CncLabScenario, "id" | "label" | "description">): CncLabScenario {
  return { ...base, ...overrides };
}

export const LAB_SCENARIOS: CncLabScenario[] = [
  base,
  ...['X','Y1','Y2','Z','A'].map((label, slot) => scenario({
    id: 'emergency-' + label.toLowerCase(), label: 'Emergency stop / ' + label, description: 'Synthetic controller HALTED after driver fault. No controller connection or physical commands.',
    machineStatus:'HALTED', axes:baseAxes(false),
    driverFaultFixture: { settings:{...faultSettings,enabled:false}, model:{
      state:{status:'halted',upTime:100},
      move:{axes:[{letter:'X',drivers:['0.0']},{letter:'Y',drivers:['0.1','0.2']},{letter:'Z',drivers:['0.3']},{letter:'A',drivers:['0.4']}]},
      boards:[{canAddress:null,drivers:[0,1,2,3,4].map(i=>({status:i===slot?512:0}))}],
      global:new Map<string,unknown>([['mdFaultValid',true],['mdFaultBoard',0],['mdFaultDriver',slot],['mdFaultCount',slot+1]])
    }}
  })),

  scenario({ id: "status-layout-short", label: "Status layout / short values", description: "Synthetic layout audit: compare cell boundaries with running/fault fixtures; no controller.", feed: {programMmMin:0,overridePercent:0}, spindle:{state:'STOPPED',rpm:0}, vfd:{enabled:true,connected:true,running:false,actualRpm:0,targetRpm:0,fault:0} }),
  scenario({ id: "status-layout-running", label: "Status layout / running values", description: "Synthetic long readings and danger border must not move cell boundaries.", machineStatus:'CHANGINGTOOL', workplaceNumber:8, feed:{programMmMin:9999,overridePercent:200}, spindle:{state:'FORWARD',rpm:24000}, probe:{state:'RAW 4095',raw:4095}, coolant:'UNKNOWN', vfd:{enabled:true,connected:true,running:true,actualRpm:24000,targetRpm:24000,fault:0} }),
  scenario({ id: "status-layout-fault", label: "Status layout / communication fault", description: "Synthetic COMM FAULT, disconnected state and unavailable readings; no controller.", connected:false, machineStatus:'DISCONNECTED', feed:{programMmMin:null,overridePercent:null}, spindle:{state:'UNKNOWN',rpm:null}, probe:{state:'UNKNOWN',raw:null}, coolant:'UNKNOWN', vfd:{enabled:true,connected:false,running:null,actualRpm:null,targetRpm:null,fault:null} }),
  scenario({ id: "dro-zero-markers", label: "DRO / zero marker borders", description: "Synthetic homed X/Y already report work zero. Virtual Zero XY demonstrates teal borders without fill; no machine commands.", axes: baseAxes().map(axis => ({ ...axis, workPosition: ["X","Y"].includes(axis.letter) ? 0 : axis.workPosition })) }),
  scenario({ id: "dro-mixed", label: "DRO / mixed axis validity", description: "X unhomed, paired Y needs rehoming, Z referenced. Raw synthetic coordinates remain in the fixture.", axes: baseAxes().map(axis => ({ ...axis, homed: axis.letter !== "X" && axis.letter !== "A" })), driverFaultFixture: faultFixture([0, 0], false, true) }),
  scenario({ id: "drivers-stale", label: "Drivers / heartbeat expires", description: "Synthetic heartbeat stops after two ticks; commands become blocked after the 3000 ms TTL.", job: { fileName: "mock.g", progress: 0 }, driverFaultFixture: { ...faultFixture([0, 0], false, false), freezeAfterTicks: 2 } }),
  scenario({ id: "drivers-ready", label: "Drivers / verified ready", description: "Synthetic paired drivers, clear event latch and verified position.", job: { fileName: "mock.g", progress: 0 }, driverFaultFixture: faultFixture([0, 0], false, false) }),
  scenario({ id: "drivers-fault", label: "Drivers / paired fault", description: "One paired motor faults: all normal motion and Start blocked; no automatic reset.", job: { fileName: "mock.g", progress: 0 }, driverFaultFixture: faultFixture([0, 1], true, true) }),
  scenario({ id: "drivers-latched", label: "Drivers / event latched", description: "Hardware clear does not clear a latched event or position distrust.", job: { fileName: "mock.g", progress: 0 }, driverFaultFixture: faultFixture([0, 0], true, true) }),
  scenario({ id: "drivers-rehome", label: "Drivers / rehome required", description: "Reset verified, latch clear; Home permitted but Jog and Start remain blocked.", job: { fileName: "mock.g", progress: 0 }, driverFaultFixture: faultFixture([0, 0], false, true) }),
  scenario({ id: "drivers-unknown", label: "Drivers / missing feedback", description: "Missing one paired motor reading is UNKNOWN, never healthy.", driverFaultFixture: faultFixture([0, null], false, false) }),
  scenario({ id: "drivers-invalid", label: "Drivers / invalid sample", description: "Producer validity false masks retained feedback and blocks normal commands.", driverFaultFixture: faultFixture([0, 0], false, false, false) }),
  scenario({ id: "idle-unhomed", label: "Idle / unhomed", description: "Fresh start before axes are referenced.", axes: baseAxes(false), messages: ["Axes must be homed before motion."] }),
  scenario({ id: "g55-fixture", label: "G55 fixture", description: "Alternate workplace with a rotated A axis.", workplaceNumber: 1, axes: [
    { letter: "X", homed: true, visible: true, workPosition: 12.5, machinePosition: 312.5 },
    { letter: "Y", homed: true, visible: true, workPosition: -8.75, machinePosition: 91.25 },
    { letter: "Z", homed: true, visible: true, workPosition: 3.2, machinePosition: 103.2 },
    { letter: "A", homed: true, visible: true, workPosition: 90, machinePosition: 90 },
  ] }),
  scenario({ id: "large-format", label: "Large format / 1300 mm", description: "Four-digit coordinates for a 1300 × 1300 mm CNC envelope.", axes: [
    { letter: "X", homed: true, visible: true, workPosition: 1300, machinePosition: 1300 },
    { letter: "Y", homed: true, visible: true, workPosition: 1299.875, machinePosition: 1299.875 },
    { letter: "Z", homed: true, visible: true, workPosition: -125.125, machinePosition: 174.875 },
    { letter: "A", homed: true, visible: true, workPosition: 180, machinePosition: 180 },
  ] }),
  scenario({ id: "probe-open", label: "Probe / open", description: "Configured probe input is not triggered.", probe: { state: "OPEN", raw: 997 } }),
  scenario({ id: "probe-triggered", label: "Probe / triggered", description: "Probe input is active.", probe: { state: "TRIGGERED", raw: 18 }, messages: ["Probe input is triggered."] }),
  scenario({ id: "spindle-running", label: "Spindle running", description: "Clockwise spindle at commanded speed.", machineStatus: "PROCESSING", spindle: { state: "FORWARD", rpm: 12030 }, feed: { programMmMin: 1250, overridePercent: 110 } }),
  scenario({ id: "coolant-on", label: "Coolant on", description: "Flood coolant output is active.", coolant: "FLOOD" }),
  scenario({ id: "job-running", label: "Job running", description: "Active milling job with spindle and coolant.", machineStatus: "PROCESSING", spindle: { state: "FORWARD", rpm: 18000 }, coolant: "FLOOD", job: { fileName: "bracket-op1.gcode", progress: 42.6 } }),
  scenario({ id: "job-paused", label: "Job paused", description: "Feed hold during an active job.", machineStatus: "PAUSED", spindle: { state: "FORWARD", rpm: 18000 }, coolant: "FLOOD", job: { fileName: "bracket-op1.gcode", progress: 42.6 }, messages: ["Job paused by operator."] }),
  scenario({ id: "tool-change", label: "Tool change", description: "Manual tool change is awaiting confirmation.", machineStatus: "CHANGING TOOL", job: { fileName: "bracket-op2.gcode", progress: 18.2 }, messages: ["Install tool T3: 6 mm end mill."] }),
  scenario({ id: "halted", label: "Machine halted", description: "Firmware halt requiring investigation and reset.", machineStatus: "HALTED", spindle: { state: "STOPPED", rpm: 0 }, messages: ["Machine halted: simulated drive fault."] }),
  scenario({ id: "vfd-unknown", label: "VFD / unknown feedback", description: "Missing measured feedback must not be labelled STOPPED or OK.",
    vfd: { enabled: true, connected: null, running: null, actualRpm: null, targetRpm: null, fault: null } }),
  scenario({ id: "model-unknown", label: "Unknown model", description: "Transport exists but machine state and readings are unknown; actions fail closed.",
    machineStatus: "UNKNOWN", axes: baseAxes(false).map(axis => ({ ...axis, workPosition: null, machinePosition: null })),
    spindle: { state: "UNKNOWN", rpm: null }, probe: { state: "UNKNOWN", raw: null }, coolant: "UNKNOWN",
    feed: { programMmMin: null, overridePercent: null } }),
  scenario({ id: "disconnected", label: "Disconnected", description: "No controller or Object Model is available.", connected: false, machineStatus: "DISCONNECTED", axes: [], spindle: { state: "UNKNOWN", rpm: null }, probe: { state: "UNKNOWN", raw: null }, coolant: "UNKNOWN", feed: { programMmMin: null, overridePercent: null }, messages: ["No machine connection. Lab fixture remains available."] }),
];
