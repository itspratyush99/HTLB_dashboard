/**
 * Several Naukri exports uploaded together are combined into one sheet, so one preview checks
 * duplicates across all of them (the same person in Monday's and Tuesday's file is caught).
 * Rows are renumbered in order; `ranges` says which rows came from which file.
 */
import type { SheetData } from "./read";

export interface FileRange {
  name: string;
  size: number;
  from: number; // first row number in the combined sheet
  to: number; // last row number
  rows: number;
}

export function combineSheets(files: { name: string; size: number; sheet: SheetData }[]): { sheet: SheetData; ranges: FileRange[] } {
  if (files.length === 1) {
    const s = files[0].sheet;
    const nums = s.rows.map((r) => r.rowNumber);
    return { sheet: s, ranges: [{ name: files[0].name, size: files[0].size, from: Math.min(...nums, 2), to: Math.max(...nums, 1), rows: s.rows.length }] };
  }
  const headers: string[] = [];
  for (const f of files) for (const h of f.sheet.headers) if (!headers.includes(h)) headers.push(h);
  const rows: SheetData["rows"] = [];
  const ranges: FileRange[] = [];
  let next = 2; // row 1 is the header, as in a single file
  for (const f of files) {
    const from = next;
    for (const r of f.sheet.rows) rows.push({ ...r, rowNumber: next++ });
    ranges.push({ name: f.name, size: f.size, from, to: next - 1, rows: f.sheet.rows.length });
  }
  return { sheet: { headers, rows }, ranges };
}

/** Name saved in Upload History: the file, or "3 files: a.xlsx, b.xlsx, c.xlsx". */
export function combinedName(ranges: FileRange[]): string {
  if (ranges.length === 1) return ranges[0].name;
  const list = ranges.map((r) => r.name).join(", ");
  return `${ranges.length} files: ${list.length > 400 ? `${list.slice(0, 400)}…` : list}`;
}
