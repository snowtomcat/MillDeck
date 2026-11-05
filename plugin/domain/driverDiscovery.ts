export interface PhysicalDriver { board: number; driver: number }
const validIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 65535;

export function driverId({ board, driver }: PhysicalDriver): string {
  return `${board}.${driver}`;
}

export function parseDriverId(value: unknown): PhysicalDriver | null {
  if (typeof value === 'string') {
    const match = /^(?:(0|[1-9]\d*)\.)?(0|[1-9]\d*)$/.exec(value);
    if (!match) return null;
    value = { board: Number(match[1] ?? 0), driver: Number(match[2]) };
  }
  if (value === null || typeof value !== 'object' || !('board' in value) || !('driver' in value)) return null;
  const board = value.board === null ? 0 : value.board;
  return validIndex(board) && validIndex(value.driver) ? { board, driver: value.driver } : null;
}

interface ModelBoard { canAddress?: unknown; drivers?: ({ status?: unknown } | null)[] | null }
export interface DriverModel {
  move?: { axes?: ({ letter?: unknown; drivers?: unknown } | null)[] };
  boards?: (ModelBoard | null)[];
}

export function discoverAxisDrivers(model: DriverModel | null, axis: string): PhysicalDriver[] | null {
  const axes = model?.move?.axes;
  if (!Array.isArray(axes)) return null;
  const matches = axes.filter(item => item?.letter === axis);
  const raw = matches[0]?.drivers;
  if (matches.length !== 1 || !Array.isArray(raw) || !raw.length) return null;
  const ids: PhysicalDriver[] = [];
  for (const value of raw) {
    const id = parseDriverId(value);
    if (!id || ids.some(item => driverId(item) === driverId(id))) return null;
    ids.push(id);
  }
  // A shared physical output is ambiguous for an axis-specific reset.
  if (axes.some(item => item?.letter !== axis && Array.isArray(item?.drivers) &&
    item.drivers.some(value => {
      const other = parseDriverId(value);
      return other && ids.some(id => driverId(id) === driverId(other));
    }))) return null;
  return ids;
}

export function driverBoardIndex(model: DriverModel, address: number): number {
  if (!Array.isArray(model.boards)) return -1;
  const matches = model.boards.flatMap((board, index) =>
    board && (board.canAddress === address || (index === 0 && address === 0 && board.canAddress === null))
      ? [index] : []);
  return matches.length === 1 ? matches[0] : -1;
}

export function nativeDriverStatus(model: DriverModel, id: PhysicalDriver): number | null | undefined {
  const board = model.boards?.[driverBoardIndex(model, id.board)];
  if (board?.drivers === null) return null; // This board supplies no driver diagnostics.
  const status = board?.drivers?.[id.driver]?.status;
  return typeof status === 'number' && Number.isSafeInteger(status) && status >= 0 ? status : undefined;
}
