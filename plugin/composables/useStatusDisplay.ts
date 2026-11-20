import { ref } from "vue";
const driverMonitoringKey = "dwccnc.builtInDriverMonitoring.v1";
export const builtInDriverMonitoring = ref(true);
try { const saved = localStorage.getItem(driverMonitoringKey); if (saved !== null) builtInDriverMonitoring.value = saved === "true"; } catch { /* Browser storage unavailable. */ }

export function setBuiltInDriverMonitoring(enabled: boolean) {
  builtInDriverMonitoring.value = enabled;
  try { localStorage.setItem(driverMonitoringKey, String(enabled)); } catch { /* Keep session preference. */ }
}

export const statusDisplayUnits = ref<"mm" | "in">("mm");
try { if (localStorage.getItem("dwccnc.statusUnits.v1") === "in") statusDisplayUnits.value = "in"; } catch { /* Browser storage unavailable. */ }
export function setStatusDisplayUnits(value: unknown) {
  if (value !== "mm" && value !== "in") return;
  statusDisplayUnits.value = value;
  try { localStorage.setItem("dwccnc.statusUnits.v1", value); } catch { /* Keep session preference. */ }
}
