import { describe, expect, it } from "vitest";
import { oneOneResults, stageKind, type ResultSession, type StageKind } from "./oneone-results";

const ivs = [
  { id: 1, name: "Pratyush", color: "#111" },
  { id: 2, name: "Parul", color: "#222" },
];
const NOW = Date.parse("2026-12-20T12:00:00+05:30");
const s = (candidate_id: string, interviewer_id: number, day: string, outcome: ResultSession["outcome"] = null): ResultSession => ({
  candidate_id,
  interviewer_id,
  start_at: `${day}T13:00:00+05:30`,
  outcome,
});

describe("stageKind", () => {
  it("reads stages by name and position", () => {
    expect(stageKind("Rejected", 10, 8)).toBe("rejected");
    expect(stageKind("No-show", 11, 8)).toBe("no_show");
    expect(stageKind("LOI Sent", 8, 8)).toBe("loi");
    expect(stageKind("Webinar Invitation", 9, 8)).toBe("loi");
    expect(stageKind("Selected", 7, 8)).toBe("attended");
    expect(stageKind("1:1 Aligned", 6, 8)).toBe("other");
  });
});

describe("oneOneResults", () => {
  const kinds: Record<string, StageKind> = { a: "loi", b: "rejected", c: "no_show", d: "loi", e: "other" };
  const r = oneOneResults(
    [
      s("a", 2, "2026-12-12"), // no button, but now at LOI: taken
      s("b", 2, "2026-12-13", "rejected"),
      s("c", 2, "2026-12-13", "no_show"),
      s("c", 2, "2026-12-15", "no_show"), // booked again: extra session
      s("d", 1, "2026-12-14", "selected"),
      s("e", 1, "2026-12-25"), // ahead: aligned, not taken
      s("d", 2, "2026-12-10", "no_show"), // d first with Parul, latest with Pratyush
    ],
    (id) => kinds[id],
    ivs,
    NOW,
  );
  it("counts each column", () => {
    const parul = r.columns.find((c) => c.name === "Parul")!;
    expect(parul).toMatchObject({ aligned: 5, taken: 2, noShow: 3, rejected: 1, loi: 1, again: 1 });
    expect(parul.loiPct).toBe(0.5);
    const pratyush = r.columns.find((c) => c.name === "Pratyush")!;
    expect(pratyush).toMatchObject({ aligned: 2, taken: 1, loi: 1, again: 0 });
  });
  it("totals add up and people count once", () => {
    expect(r.total).toMatchObject({ aligned: 7, taken: 3, rejected: 1, loi: 2, again: 1 });
    expect(r.total.loiPct).toBeCloseTo(2 / 3);
  });
});
