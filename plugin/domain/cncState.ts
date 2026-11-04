export interface AxisSnapshot {
  letter: string;
  homed: boolean;
  visible: boolean;
  workPosition: number | null;
  machinePosition: number | null;
}
export function formatPosition(value: number | null, decimals = 3): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(decimals)
    : "---";
}

export function formatWorkplace(workplaceNumber: number | null | undefined): string {
  if (typeof workplaceNumber !== "number") {
    return "WCS ?";
  }

  if (workplaceNumber >= 0 && workplaceNumber <= 5) {
    return `G${54 + workplaceNumber}`;
  }

  if (workplaceNumber >= 6 && workplaceNumber <= 8) {
    return `G59.${workplaceNumber - 5}`;
  }

  return `WCS ${workplaceNumber}`;
}

export function homingSummary(axes: ReadonlyArray<AxisSnapshot>): string {
  const required = axes.filter((axis) => axis.visible && ["X", "Y", "Z"].includes(axis.letter.toUpperCase()));
  if (required.length === 0) {
    return "NO AXES";
  }

  const homed = required.filter((axis) => axis.homed).map((axis) => axis.letter.toUpperCase());
  return homed.length === required.length ? "XYZ HOMED" : `HOMED ${homed.join("") || "NONE"}`;
}
