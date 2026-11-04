export interface UtilityFan { index: number; label: string }
export interface UtilityTemperature { source: 'analog' | 'mcu' | 'pi'; index: number; label: string }
export interface MachineUtilities {
  fans: UtilityFan[];
  temperatures: UtilityTemperature[];
  showPower: boolean;
  showSbc: boolean;
  storageVolume: number;
  showLight: boolean;
  showPark: boolean;
  enablePiPower: boolean;
  parkMacro: string;
  brightnessMacros: string[];
  brightnessLevels: number[];
}
export const DEFAULT_MACHINE_UTILITIES: MachineUtilities = {
  fans: [], temperatures: [{ source: 'mcu', index: 0, label: 'Duet MCU' }],
  showPower: true, showSbc: true, storageVolume: 0, showLight: false, showPark: false,
  enablePiPower: false, parkMacro: '', brightnessMacros: ['', '', '', ''], brightnessLevels: [0,25,75,100],
};
export function normalizeMachineUtilities(value: unknown): MachineUtilities {
  if (value === undefined) return structuredClone(DEFAULT_MACHINE_UTILITIES);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Machine utilities must be an object');
  const input = value as Record<string, unknown>;
  const result = structuredClone(DEFAULT_MACHINE_UTILITIES);
  for (const key of ['showPower', 'showSbc', 'showLight', 'showPark', 'enablePiPower'] as const) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== 'boolean') throw new Error(`${key} must be Boolean`);
      result[key] = input[key];
    }
  }
  const index = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 255;
  if (input.storageVolume !== undefined) {
    if (!index(input.storageVolume)) throw new Error('Storage volume index must be an integer from 0 to 255');
    result.storageVolume = input.storageVolume as number;
  }
  const label = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 60;
  if (input.fans !== undefined) {
    if (!Array.isArray(input.fans) || input.fans.length > 32) throw new Error('Select at most 32 fans');
    const seen = new Set<number>();
    result.fans = input.fans.map(f => {
      if (!f || !index(f.index) || !label(f.label) || seen.has(f.index)) throw new Error('Fans require unique indices and labels');
      seen.add(f.index); return { index: f.index, label: f.label.trim() };
    });
  }
  if (input.temperatures !== undefined) {
    if (!Array.isArray(input.temperatures) || input.temperatures.length > 32) throw new Error('Select at most 32 temperatures');
    const seen = new Set<string>();
    result.temperatures = input.temperatures.map(t => {
      if (!t || !['analog', 'mcu', 'pi'].includes(t.source) || !label(t.label)) throw new Error('Choose a temperature source and enter a display name');
      const sensorIndex = t.source === 'pi' ? 0 : t.index;
      if (!index(sensorIndex)) throw new Error(`Temperature "${t.label}" needs an index from 0 to 255`);
      const key = `${t.source}:${sensorIndex}`;
      if (seen.has(key)) throw new Error(`Temperature "${t.label}" duplicates ${t.source === 'pi' ? 'SBC CPU' : key}`);
      seen.add(key); return { source: t.source, index: sensorIndex, label: t.label.trim() };
    });
  }
  const macro = (v: unknown) => {
    if (typeof v !== 'string' || v.length > 240 || /[\r\n"\x00\\]/.test(v) || v.split('/').includes('..') || (v.trim() && !/^(?:0:)?\/(?:macros|sys)\/.+/.test(v.trim()))) throw new Error('Use an absolute /macros/ or /sys/ macro path without quotes or line breaks');
    return v.trim();
  };
  if (input.parkMacro !== undefined) result.parkMacro = macro(input.parkMacro);
  if (input.brightnessLevels !== undefined) {
    const levels = input.brightnessLevels;
    if (!Array.isArray(levels) || levels.length !== 4 || levels[0] !== 0 || levels.some((v,i) => typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100 || (i > 0 && v <= levels[i-1]))) throw new Error('Brightness needs four increasing integer percentages: OFF (0), then three values up to 100');
    result.brightnessLevels = [...levels];
  }
  if (input.brightnessMacros !== undefined) {
    if (!Array.isArray(input.brightnessMacros) || input.brightnessMacros.length !== 4) throw new Error('Brightness requires four macro paths');
    result.brightnessMacros = input.brightnessMacros.map(macro);
  }
  return result;
}
export function telemetryNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
