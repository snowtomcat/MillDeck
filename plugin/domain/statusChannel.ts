export function statusChannel(inputs: any[], motionSystem: number, commandChannel: 'SBC' | 'HTTP' | null, status: string) {
  const channels = (inputs ?? []).filter(input => input && input.active === true && input.motionSystem === motionSystem);
  const programs = channels.filter(input => /^File\d*$/.test(String(input.name)) && typeof input.currentFile === 'string' && input.currentFile.trim().length > 0);
  let channel: any = null;
  let reason = 'No unambiguous command channel';
  if (programs.length) {
    if (programs.length === 1 && programs[0].inMacro === false) channel = programs[0];
    reason = 'Program channel is ambiguous or executing a macro';
  } else if (['idle', 'off'].includes(status.toLowerCase()) && commandChannel) {
    const candidates = channels.filter(input => input.name === commandChannel && input.inMacro === false && !input.currentFile);
    if (candidates.length === 1) channel = candidates[0];
  }
  return { mode: typeof channel?.axesRelative === 'boolean' ? channel.axesRelative ? 'INC' : 'ABS' : 'UNKNOWN',
    units: channel?.distanceUnit === 'mm' ? 'mm' : channel?.distanceUnit === 'in' ? 'inch' : 'UNKNOWN',
    channel: channel?.name ?? reason };
}
