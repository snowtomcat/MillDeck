import { ref } from "vue";
export interface ViewerTable { x: number; y: number; minX: number; minY: number }
const key = "dwccnc.viewerTable.v1";
export function validViewerTable(value: unknown): value is ViewerTable {
  if (!value || typeof value !== "object") return false;
  const v = value as ViewerTable;
  return [v.x, v.y, v.minX, v.minY].every(n => typeof n === "number" && Number.isFinite(n)) && v.x > 0 && v.y > 0 && v.x <= 100000 && v.y <= 100000 && Math.abs(v.minX) <= 100000 && Math.abs(v.minY) <= 100000;
}
// Manual preview reference; never reads or changes controller configuration.
export const viewerTable = ref<ViewerTable>({ x: 1300, y: 1300, minX: 0, minY: 0 });
try {
  const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
  if (validViewerTable(saved)) viewerTable.value = saved;
} catch { /* Keep explicit preview defaults when storage is unavailable. */ }
export function saveViewerTable(value: unknown) {
  if (!validViewerTable(value)) throw new Error("Enter finite positive table sizes up to 100000 mm and finite minimum coordinates within +/-100000 mm.");
  window.localStorage.setItem(key, JSON.stringify(value));
  viewerTable.value = { ...value };
}
