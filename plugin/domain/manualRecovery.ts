// Producer contract prototype. No firmware commands or Object Model writes.
export type RecoveryPhase = "IDLE" | "CONFIRM RESET" | "RESET PENDING" | "HOME REQUIRED" | "HOME PENDING" | "VERIFIED" | "ABORTED";
export interface RecoverySample {
  session: string; sequence: number; fresh: boolean; idle: boolean; spindleStopped: boolean;
  physicalClear: boolean; latchClear: boolean; rehome: boolean; homed: boolean;
  operation: number; outcome: "none" | "started" | "success" | "failed";
}

export function createManualRecovery(timeoutMs = 30000) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000) throw new Error("Invalid recovery timeout");
  let phase: RecoveryPhase = "IDLE";
  let reason = "Manual reset requires operator confirmation";
  let session = "", sequence = -1, baseline = -1, operation = 0, deadline = 0, lastTime = 0;
  let started = false;
  const valid = (s: RecoverySample) => s.fresh === true && typeof s.session === "string" && s.session.length > 0
    && Number.isSafeInteger(s.sequence) && s.sequence >= 0 && Number.isSafeInteger(s.operation) && s.operation >= 0
    && [s.idle, s.spindleStopped, s.physicalClear, s.latchClear, s.rehome, s.homed].every(value => typeof value === "boolean")
    && ["none", "started", "success", "failed"].includes(s.outcome);
  function abort(message: string) { phase = "ABORTED"; reason = message; }
  function observe(s: RecoverySample, now: number) {
    if (["IDLE", "ABORTED"].includes(phase)) return;
    if (!Number.isFinite(now) || now < lastTime || !valid(s) || s.session !== session || s.sequence < sequence) return abort("Feedback lost or producer restarted; start a new manual recovery");
    lastTime = now;
    if (phase !== "VERIFIED" && now >= deadline) return abort("Recovery confirmation timed out");
    if (!s.idle || !s.spindleStopped) return abort("Recovery requires idle machine and known stopped spindle");
    sequence = s.sequence;
    if (phase === "VERIFIED") {
      if (!s.physicalClear || !s.latchClear || s.rehome || !s.homed) abort("Position trust lost after verification");
      return;
    }
    if (phase === "HOME REQUIRED" && (!s.physicalClear || !s.latchClear || !s.rehome)) return abort("Reset readback changed before homing");
    if (!["RESET PENDING", "HOME PENDING"].includes(phase) || s.sequence <= baseline) return;
    if (s.operation !== operation) return abort("Recovery operation correlation changed");
    if (s.outcome === "failed") return abort("Producer reports operation failure");
    if (phase === "HOME PENDING" && (!s.physicalClear || !s.latchClear)) return abort("Driver fault during homing");
    if (s.outcome === "started") { if (!started) { started = true; baseline = s.sequence; } return; }
    // A reply, retained homed=true or uncorrelated completion is not proof.
    if (s.outcome !== "success" || !started) return;
    if (!s.physicalClear || !s.latchClear) return abort("Reset did not clear every mapped driver and latch");
    if (phase === "RESET PENDING") {
      if (!s.rehome) return abort("Reset must retain rehome requirement");
      phase = "HOME REQUIRED"; reason = "Reset verified; homing still required";
    } else {
      if (s.rehome || !s.homed) return abort("Homing completion lacks homed and rehome readback");
      phase = "VERIFIED"; reason = "Correlated homing completion and position readback verified";
    }
  }
  function requestReset(s: RecoverySample, now: number) {
    if (!valid(s) || !s.idle || !s.spindleStopped || !Number.isFinite(now)) throw new Error("Fresh idle feedback and stopped spindle required");
    session = s.session; sequence = s.sequence; deadline = now + timeoutMs; lastTime = now;
    phase = "CONFIRM RESET"; reason = "Confirm manual reset of the complete logical axis";
  }
  function begin(s: RecoverySample, now: number, home: boolean) {
    observe(s, now);
    if (phase !== (home ? "HOME REQUIRED" : "CONFIRM RESET")) throw new Error(reason);
    if (s.operation >= Number.MAX_SAFE_INTEGER) { abort("Operation counter exhausted"); throw new Error(reason); }
    operation = s.operation + 1; baseline = s.sequence; started = false; deadline = now + timeoutMs;
    phase = home ? "HOME PENDING" : "RESET PENDING";
    reason = "Waiting for producer start and completion proof";
    return operation;
  }
  return { observe, requestReset, confirmReset: (s: RecoverySample, now: number) => begin(s, now, false),
    requestHome: (s: RecoverySample, now: number) => begin(s, now, true), cancel: () => abort("Cancelled by operator"),
    get phase() { return phase; }, get reason() { return reason; }, get started() { return started; } };
}
