import type { AxisSnapshot } from "./cncState";
import type { ConfiguredAction } from "./machineProfile";
export function zeroActionForWorkplace(action: ConfiguredAction, workplace: string): ConfiguredAction {
  const match = /^G(5[4-9])$/.exec(workplace);
  if (!match) throw new Error("Select a supported G54–G59 work coordinate system");
  if (action.mode === "macro") {
    if (workplace !== "G54") throw new Error("Review this custom zero macro for the active work offset; it may select G54");
    return action;
  }
  if (!/^G10\s+L20\s+P1\s+(?:[XYZA]0\s*)+$/i.test(action.value.trim())) throw new Error("Review custom work-zero code before using the active-offset control");
  return { ...action, policy: { ...action.policy, requiredHomedAxes: /^G10\s+L20\s+P1\s+A0$/i.test(action.value.trim()) ? action.policy.requiredHomedAxes.filter(axis => axis.toUpperCase() !== "A") : action.policy.requiredHomedAxes }, value: action.value.replace(/\bP1\b/i, `P${Number(match[1]) - 53}`) };
}
export function createWorkZeroMarkers() {
  let context = "", serial = 0;
  const marked = new Set<string>();
  let pending: { id: number; axes: string[]; context: string; acknowledged: boolean; expires: number } | null = null;
  return {
    clear(letters?: string[]) { if (letters) letters.forEach(axis => marked.delete(axis)); else marked.clear(); pending = null; },
    begin(axes: string[], key: string, now: number) {
      axes.forEach(axis => marked.delete(axis));
      pending = { id: ++serial, axes, context: key, acknowledged: false, expires: now + 10000 };
      return serial;
    },
    acknowledge(id: number, succeeded: boolean) { if (pending?.id === id) { if (succeeded) pending.acknowledged = true; else pending = null; } },
    observe(key: string, axes: AxisSnapshot[], now: number) {
      if (key !== context) { context = key; marked.clear(); if (pending?.context !== key) pending = null; }
      const axis = (letter: string) => axes.filter(item => item.letter.toUpperCase() === letter);
      const origin = (letter: string) => {
        const values = axis(letter), item = values[0];
        return values.length === 1 && (item.homed || letter === "A") && item.machinePosition !== null && item.workPosition !== null
          && Number.isFinite(item.machinePosition) && Number.isFinite(item.workPosition) ? item.machinePosition - item.workPosition : null;
      };
      // The marker records an accepted work-zero setup, not current position.
      // Machine/user positions can update independently during motion.
      for (const letter of marked) if (origin(letter) === null) marked.delete(letter);
      if (pending && now >= pending.expires) pending = null;
      if (pending?.acknowledged && pending.context === key && pending.axes.every(letter => origin(letter) !== null && Math.abs(axis(letter)[0].workPosition!) <= .001)) {
        for (const letter of pending.axes) marked.add(letter);
        pending = null;
      }
      return [...marked.keys()];
    },
  };
}
