import { describe, expect, it } from "vitest";
import { calcSessions, type CalcMove, type CalcSession } from "./sessions-calc";

const PARUL = 1;
const GURLEEN = 2;
const NOW = Date.parse("2026-12-26T12:00:00+05:30");
const s = (id: string, cand: string, iv: number, at: string, outcome: CalcSession["outcome"] = null): CalcSession => ({
  id,
  candidate_id: cand,
  interviewer_id: iv,
  role: "HOS",
  start_at: new Date(`${at}+05:30`).toISOString(),
  outcome,
});
const counts = (r: ReturnType<typeof calcSessions>, iv: number) => r.rows.find((x) => x.id === iv)!.counts;

describe("calcSessions", () => {
  it("a no-show with Parul rebooked to Gurleen (two sessions) counts once for each", () => {
    const r = calcSessions([s("a", "c1", PARUL, "2026-12-19T13:00:00", "no_show"), s("b", "c1", GURLEEN, "2026-12-24T13:00:00", "selected")], [], () => false, NOW);
    expect(counts(r, PARUL)).toMatchObject({ aligned: 1, noShow: 1, taken: 0 });
    expect(counts(r, GURLEEN)).toMatchObject({ aligned: 1, taken: 1, selected: 1 });
    expect(r.total.counts.aligned).toBe(2);
  });

  it("a no-show rescheduled on the same session to Gurleen keeps Parul's no-show (from the move log)", () => {
    const sessions = [s("a", "c1", GURLEEN, "2026-12-24T13:00:00", "rejected")];
    const moves: CalcMove[] = [
      { session_id: "a", candidate_id: "c1", role: "HOS", from_interviewer_id: PARUL, to_interviewer_id: GURLEEN, from_start: new Date("2026-12-19T13:00:00+05:30").toISOString(), from_outcome: "no_show", source: "move" },
    ];
    const r = calcSessions(sessions, moves, () => false, NOW);
    expect(counts(r, PARUL)).toMatchObject({ aligned: 1, noShow: 1 });
    expect(counts(r, GURLEEN)).toMatchObject({ aligned: 1, taken: 1, rejected: 1 });
    expect(r.cells[`${PARUL}|noShow`][0]).toMatchObject({ candidate_id: "c1", result: "no_show" });
  });

  it("an unmarked session moved to someone else is Moved away, not Aligned", () => {
    const moves: CalcMove[] = [
      { session_id: "a", candidate_id: "c1", role: "HOS", from_interviewer_id: PARUL, to_interviewer_id: GURLEEN, from_start: new Date("2026-12-27T13:00:00+05:30").toISOString(), from_outcome: null, source: "move" },
    ];
    const r = calcSessions([s("a", "c1", GURLEEN, "2026-12-28T13:00:00")], moves, () => false, NOW);
    expect(counts(r, PARUL)).toMatchObject({ aligned: 0, movedAway: 1 });
    expect(counts(r, GURLEEN)).toMatchObject({ aligned: 1, upcoming: 1 });
  });

  it("a time-only move with the same interviewer and no result changes nothing", () => {
    const moves: CalcMove[] = [
      { session_id: "a", candidate_id: "c1", role: "HOS", from_interviewer_id: PARUL, to_interviewer_id: PARUL, from_start: new Date("2026-12-27T13:00:00+05:30").toISOString(), from_outcome: null, source: "move" },
    ];
    const r = calcSessions([s("a", "c1", PARUL, "2026-12-28T13:00:00")], moves, () => false, NOW);
    expect(counts(r, PARUL)).toMatchObject({ aligned: 1, movedAway: 0 });
  });

  it("not marked vs upcoming, show-up % and LOI credit to the latest Selected", () => {
    const r = calcSessions(
      [
        s("a", "c1", PARUL, "2026-12-20T13:00:00"),
        s("b", "c2", PARUL, "2026-12-28T13:00:00"),
        s("c", "c3", PARUL, "2026-12-20T13:10:00", "selected"),
        s("d", "c3", GURLEEN, "2026-12-22T13:10:00", "selected"),
        s("e", "c4", PARUL, "2026-12-21T13:10:00", "no_show"),
      ],
      [],
      (id) => id === "c3",
      NOW,
    );
    expect(counts(r, PARUL)).toMatchObject({ notMarked: 1, upcoming: 1, selected: 1, noShow: 1, loi: 0 });
    expect(counts(r, GURLEEN)).toMatchObject({ selected: 1, loi: 1 });
    expect(r.rows.find((x) => x.id === PARUL)!.showUpPct).toBe(0.5);
    expect(r.daily.map((d) => d.day)).toEqual(["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-28"]);
  });

  it("LOI sent counts each person once, for their interviewer when it happened", () => {
    const r = calcSessions([], [], () => false, NOW, [
      { candidate_id: "c1", interviewer_id: PARUL, at: "2026-12-20T10:00:00Z" },
      { candidate_id: "c1", interviewer_id: PARUL, at: "2026-12-21T10:00:00Z" },
      { candidate_id: "c2", interviewer_id: null, at: "2026-12-21T10:00:00Z" },
    ]);
    expect(r.rows.find((x) => x.id === PARUL)!.counts.loiSent).toBe(1);
    expect(r.rows.find((x) => x.id === null)!.counts.loiSent).toBe(1);
    expect(r.total.counts.loiSent).toBe(2);
  });
});
