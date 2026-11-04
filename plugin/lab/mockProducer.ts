import type { DriverFaultSettings } from "../domain/driverFault";

export type ProducerAction = "resume" | "freeze" | "fail" | "disconnect" | "reconnect" | "restart";
export interface MockDriverFixture {
  settings: DriverFaultSettings;
  model: unknown;
  freezeAfterTicks?: number;
  transportConnected?: boolean;
}

// Pure synthetic producer. No controller, network, reset or latch/rehome writes.
export function createMockProducer(fixture: MockDriverFixture) {
  const globals = (fixture.model as { global: Map<string, unknown> }).global;
  let paused = false;
  let ticks = 0;
  let label = "RUNNING";
  const validity = fixture.settings.freshGlobal;
  const heartbeat = fixture.settings.heartbeatGlobal;
  const initialValid = globals.get(validity);
  function tick() {
    if (paused || fixture.transportConnected === false) return;
    if (fixture.freezeAfterTicks !== undefined && ticks >= fixture.freezeAfterTicks) { label = "FROZEN"; return; }
    if (globals.get(validity) !== true && globals.get(validity) !== 1) return;
    const counter = globals.get(heartbeat);
    if (typeof counter !== "number" || !Number.isSafeInteger(counter) || counter < 0 || counter === Number.MAX_SAFE_INTEGER) {
      globals.set(validity, false); label = "INVALID COUNTER"; return;
    }
    // Physical/latch/rehome values are the fixture's coherent accepted snapshot.
    globals.set(heartbeat, counter + 1);
    ticks++;
  }
  function control(action: ProducerAction) {
    paused = action !== "resume";
    if (action === "resume") { globals.set(validity, initialValid); ticks = 0; label = "RUNNING"; }
    if (action === "freeze") label = "FROZEN";
    if (action === "fail") { globals.set(validity, false); label = "POLL FAILED"; }
    if (action === "disconnect") { fixture.transportConnected = false; label = "DISCONNECTED"; }
    if (action === "reconnect") { fixture.transportConnected = true; label = "RECONNECTED / PAUSED"; }
    if (action === "restart") { globals.set(heartbeat, 0); globals.set(validity, initialValid); label = "RESTARTED / PAUSED"; }
  }
  return { tick, control, get label() { return label; } };
}
