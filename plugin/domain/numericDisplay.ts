// Remove arithmetic noise only within a few ULPs; retain intentional fractions.
export function cleanNumeric(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Number(value.toPrecision(15));
  return Math.abs(value - rounded) <= Number.EPSILON * Math.abs(value) * 8 ? rounded : value;
}
export function formatNumeric(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '---';
  const cleaned = cleanNumeric(value);
  const rounded = Number(cleaned.toFixed(6));
  return String(rounded === 0 && cleaned !== 0 ? cleaned : rounded);
}
export function stepNumeric(value: number, step: number, direction: -1 | 1, min: number, max: number): number | null {
  if (![value, step, min, max].every(Number.isFinite) || step <= 0 || min > max) return null;
  return cleanNumeric(Math.min(max, Math.max(min, cleanNumeric(value) + direction * step)));
}
