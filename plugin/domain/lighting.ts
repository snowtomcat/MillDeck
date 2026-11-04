export function lightOutputState(model: unknown, port: number | null, connected: boolean): "on" | "off" | "unknown" {
  if (!connected || port === null) return "unknown";
  const value = (model as { state?: { gpOut?: Array<{ pwm?: unknown } | null> } })?.state?.gpOut?.[port]?.pwm;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value > 0 ? "on" : "off" : "unknown";
}
