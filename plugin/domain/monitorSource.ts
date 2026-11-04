import { activeJobStatuses } from "./liveJob";
// Local inspection never proves that a file is the currently executing job.
export function chooseMonitorSource(lab: boolean, status: string, local: boolean, controller: boolean): "local" | "controller" | "none" {
  if(lab) return local ? "local" : "none";
  if(activeJobStatuses.has(status.toLowerCase())) return controller ? "controller" : "none";
  return local ? "local" : controller ? "controller" : "none";
}
