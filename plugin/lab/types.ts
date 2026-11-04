import type { AxisSnapshot } from "../domain/cncState";
import type { MockDriverFixture } from "./mockProducer";

export interface CncLabScenario {
  id: string;
  label: string;
  description: string;
  connected: boolean;
  machineStatus: string;
  workplaceNumber: number;
  axes: AxisSnapshot[];
  spindle: { state: string; rpm: number | null };
  vfd?: { enabled: boolean; connected: boolean | null; running: boolean | null; actualRpm: number | null; targetRpm: number | null; fault: number | null };
  probe: { state: string; raw: number | null };
  coolant: string;
  feed: { programMmMin: number | null; overridePercent: number | null };
  job: { fileName: string | null; progress: number | null };
  messages: string[];
  driverFaultFixture?: MockDriverFixture;
}

export interface LabCommand {
  id: number;
  timestamp: string;
  label: string;
  code: string;
  result: "SIMULATED";
}
