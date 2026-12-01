import { describe, expect, it } from "vitest";
import { combinedName, combineSheets } from "./combine";

const sheet = (headers: string[], names: string[]) => ({
  headers,
  rows: names.map((n, i) => ({ rowNumber: i + 2, values: Object.fromEntries(headers.map((h) => [h, h === "Name" ? n : "x"])), links: {} })),
});

describe("combining Naukri files", () => {
  it("renumbers rows and records where each file's rows are", () => {
    const { sheet: s, ranges } = combineSheets([
      { name: "mon.xlsx", size: 10, sheet: sheet(["Name", "Phone"], ["A", "B"]) },
      { name: "tue.xlsx", size: 20, sheet: sheet(["Name", "Phone", "Extra"], ["C"]) },
    ]);
    expect(s.headers).toEqual(["Name", "Phone", "Extra"]);
    expect(s.rows.map((r) => [r.rowNumber, r.values.Name])).toEqual([[2, "A"], [3, "B"], [4, "C"]]);
    expect(ranges).toEqual([
      { name: "mon.xlsx", size: 10, from: 2, to: 3, rows: 2 },
      { name: "tue.xlsx", size: 20, from: 4, to: 4, rows: 1 },
    ]);
    expect(combinedName(ranges)).toBe("2 files: mon.xlsx, tue.xlsx");
  });
  it("leaves a single file as it is", () => {
    const one = sheet(["Name"], ["A"]);
    expect(combineSheets([{ name: "a.xlsx", size: 1, sheet: one }]).sheet).toBe(one);
  });
});
