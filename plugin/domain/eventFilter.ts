export const EVENT_CATEGORIES = ["job", "console", "command", "connection", "viewer", "system"] as const;
export type EventCategory = typeof EVENT_CATEGORIES[number];
export function eventCategory(kind: string): EventCategory {
  if (kind === "job" || kind === "command" || kind === "connection") return kind;
  if (["console", "controller-message", "dwc", "driver-reset"].includes(kind)) return "console";
  return kind.startsWith("viewer") ? "viewer" : "system";
}
export function normalizeEventFilter(value: unknown): EventCategory[] {
  if (!Array.isArray(value) || value.some(item => !EVENT_CATEGORIES.includes(item))) return [...EVENT_CATEGORIES];
  return EVENT_CATEGORIES.filter(item => value.includes(item));
}
