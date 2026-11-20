import { useMachineStore } from '@/stores/machine';
import { LAB_MODE } from '../../lab/labState';

/** Refresh only the selected analog sensor states; never dispatch G-code or change query verbosity. */
export async function refreshTemperatureStates(indices: number[], signal: AbortSignal): Promise<boolean> {
 if(LAB_MODE || signal.aborted) return false;
 const machine=useMachineStore(), connector=machine.connector;
 const connected=()=>machine.isConnected&&!machine.isConnecting&&!machine.isReconnecting&&!machine.isDisconnecting&&machine.connector===connector&&!signal.aborted;
 if(!connector||!connected()) return false;
 const selected=[...new Set(indices)].filter(index=>Number.isInteger(index)&&index>=0&&index<=255);
 const targets=selected.map(index=>({index,sensor:machine.model.sensors.analog[index],state:machine.model.sensors.analog[index]?.state}));
 if(!targets.length)return false;
 // DSF's supported status endpoint returns a full snapshot. Standalone can query just analog sensors.
 // Reuse the authenticated connector, including its base URL and session handling.
 const data: unknown=await connector.request('GET',machine.isSbcMode?'machine/status':'rr_model',machine.isSbcMode?null:{key:'sensors.analog',flags:'d99'},'json',undefined,5000,undefined,signal,undefined,0);
 if(!connected())return false;
 const record=(value:unknown):Record<string,unknown>=>value!==null&&typeof value==='object'?value as Record<string,unknown>:{};
 const analog=machine.isSbcMode?record(record(data).sensors).analog:record(data).result;
 if(!Array.isArray(analog))throw new Error('Temperature snapshot has no analog sensor array');
 let retry=false;
 for(const target of targets){
  const fresh=record(analog[target.index]),sensor=machine.model.sensors.analog[target.index];
  if(!sensor||sensor!==target.sensor||sensor.state!==target.state)continue;
  if(typeof fresh.state!=='string'||typeof fresh.name!=='string'||fresh.name!==sensor.name)continue;
  // Merge the reported state alone: live readings remain stream-owned; errors are never coerced to OK.
  sensor.update({state:fresh.state});
  retry ||= sensor.state==='notReady';
 }
 return retry;
}
