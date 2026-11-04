import { ref } from "vue";
export const statusDisplayUnits = ref<"mm" | "in">("mm");
try { if (localStorage.getItem("dwccnc.statusUnits.v1") === "in") statusDisplayUnits.value = "in"; } catch { /* Browser storage unavailable. */ }
export function setStatusDisplayUnits(value: unknown) {
  if (value !== "mm" && value !== "in") return;
  statusDisplayUnits.value = value;
  try { localStorage.setItem("dwccnc.statusUnits.v1", value); } catch { /* Keep session preference. */ }
}
