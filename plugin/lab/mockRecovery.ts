import { createManualRecovery, type RecoverySample } from "../domain/manualRecovery";
import { readDriverFaults } from "../domain/driverFault";
import type { CncLabScenario } from "./types";

// Explicit synthetic inputs only. Never imported by the live command gateway.
export function createMockRecovery(scenario: CncLabScenario) {
  const fixture = scenario.driverFaultFixture!;
  const model = fixture.model as { boards: Array<{ drivers: Array<{ status: number }> }>; global: Map<string, unknown> };
  const axis = fixture.settings.axes[0];
  const workflow = createManualRecovery();
  let session = "mock-session-1", operation = 0, outcome: RecoverySample["outcome"] = "none";
  let pending: "success" | "failed" | null = null, completionBaseline = -1;
  function sample(): RecoverySample {
    const faults = readDriverFaults(fixture.settings, model, scenario.connected && fixture.transportConnected !== false);
    const state = faults.axes[0];
    return { session, sequence: Number(model.global.get(fixture.settings.heartbeatGlobal)), fresh: !faults.reason,
      idle: scenario.machineStatus === "IDLE", spindleStopped: scenario.spindle.state === "STOPPED" && scenario.spindle.rpm === 0,
      physicalClear: state?.physical === "OK", latchClear: state?.latched === false,
      rehome: model.global.get(axis.rehomeGlobal) === true,
      homed: scenario.axes.find(item => item.letter === axis.axis)?.homed === true, operation, outcome };
  }
  function poll() {
    const current = sample();
    workflow.observe(current, performance.now());
    if (pending && current.sequence > completionBaseline && current.fresh && ["RESET PENDING", "HOME PENDING"].includes(workflow.phase)) {
      if (pending === "success") {
        for (const driver of axis.drivers) { model.boards[driver.board].drivers[driver.driver].status = 0; model.global.set(driver.latchedGlobal, false); }
        if (workflow.phase === "HOME PENDING") {
          model.global.set(axis.rehomeGlobal, false);
          const dro = scenario.axes.find(item => item.letter === axis.axis); if (dro) dro.homed = true;
        }
      }
      outcome = pending; pending = null;
      workflow.observe(sample(), performance.now());
    }
    if (workflow.phase === "ABORTED") pending = null;
  }
  function control(action: "request" | "confirm" | "home" | "success" | "failure" | "cancel") {
    try {
      const now = performance.now();
      if (action === "request") { outcome = "none"; pending = null; workflow.requestReset(sample(), now); }
      if (action === "confirm" || action === "home") {
        operation = action === "confirm" ? workflow.confirmReset(sample(), now) : workflow.requestHome(sample(), now);
        outcome = "started";
        // An accepted reset invalidates position, including retained homed bits.
        model.global.set(axis.rehomeGlobal, true);
        const dro = scenario.axes.find(item => item.letter === axis.axis); if (dro) dro.homed = false;
      }
      if (action === "success" || action === "failure") {
        poll();
        if (!["RESET PENDING", "HOME PENDING"].includes(workflow.phase)) throw new Error("No active synthetic operation");
        if (!workflow.started) throw new Error("Wait for an observed producer start before completion");
        pending = action === "success" ? "success" : "failed"; completionBaseline = sample().sequence;
      }
      if (action === "cancel") workflow.cancel();
      poll();
      return workflow.reason;
    } catch (error) { return error instanceof Error ? error.message : String(error); }
  }
  function invalidate() { session += "-restart"; pending = null; workflow.cancel(); }
  return { workflow, poll, control, invalidate };
}
