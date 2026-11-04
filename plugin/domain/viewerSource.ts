// Bounded source inspection, separate from the renderer's internal move index.
export function sourcePage(text: string, page: number, size = 40) {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1 || size > 100) throw new Error("Invalid source page");
  const lines = text.split(/\r\n|\n|\r/);
  if (lines.at(-1) === "") lines.pop();
  const pages = Math.max(1, Math.ceil(lines.length / size));
  const selected = Math.min(page, pages - 1);
  return { page: selected, pages, count: lines.length, rows: lines.slice(selected * size, (selected + 1) * size).map((text, index) => ({ number: selected * size + index + 1, text })) };
}
