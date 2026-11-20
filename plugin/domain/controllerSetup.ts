import { HANDLER_PATH, POLICY_PATH, policyCode, policyFileResponse, startupLoadsPolicy } from './driverEmergency';
export interface SetupFiles { handler: string | null; policy: string | null; startup: string; }
export interface SetupWrite { path: string; before: string | null; after: string; }
export interface SetupPlan { policyPath: string; files: SetupWrite[]; replacesCustom: boolean; observed: SetupFiles; }
export function validateMacroPath(path: string): string {
  if (path.length > 180 || !/^0:\/(?:sys|macros)\/[A-Za-z0-9_./ -]+\.g$/.test(path) || path.includes('..') || path.includes('//')) throw new Error('Use a .g file under 0:/sys/ or 0:/macros/; no traversal or G-code characters');
  return path;
}
export function validatePolicyPath(path: string): string {
  validateMacroPath(path);
  if (/^0:\/sys\/(?:config[^/]*|home[^/]*|daemon|pause|resume|stop|cancel|start|sleep|bed|mesh|deployprobe|retractprobe|trigger[^/]*|t(?:pre|post|free)[^/]*|[^/]*-(?:error|fault|warning|stall|timeout|reconnect))\.g$/i.test(path)) throw new Error('Do not use a firmware hook as the policy file');
  if ([HANDLER_PATH, '0:/sys/config.g', '0:/sys/config-override.g', '0:/sys/daemon.g'].some(name => name.toLowerCase() === path.toLowerCase())) throw new Error('Choose a separate policy file, not a firmware handler or startup file');
  return path;
}
export function makeSetupPlan(files: SetupFiles, handler: string, path = POLICY_PATH): SetupPlan {
  validatePolicyPath(path);
  const same = (a: string | null, b: string) => a?.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
  if (files.policy !== null && policyFileResponse(files.policy)===null) throw new Error('Selected policy file is not a MillDeck policy. Choose a new path or Custom setup; existing macros are not overwritten');
  const replacesCustom = files.handler !== null && !same(files.handler, handler);
  const newline = files.startup.includes('\r\n') ? '\r\n' : '\n';
  const startup = startupLoadsPolicy(files.startup, path) ? files.startup : files.startup + (files.startup.endsWith('\n') ? '' : newline) + `; MillDeck shared driver-fault policy${newline}M98 P"${path}"${newline}`;
  const policy = policyCode(files.policy===null?'emergency':policyFileResponse(files.policy)!);
  const writes: SetupWrite[] = [
    {path, before:files.policy, after:policy},
    {path:'0:/sys/config.g',before:files.startup,after:startup},
    {path:HANDLER_PATH,before:files.handler,after:handler},
  ];
  return {policyPath:path,replacesCustom,observed:{...files},files:writes.filter(write=>!same(write.before,write.after))};
}
