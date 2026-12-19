import { describe, expect, it } from "vitest";
import { defaultHours, fitsHours, readHours } from "./hours";
import { pickSlot, type Availability } from "./plan";

const at = (s: string) => new Date(`${s}+05:30`);
const prat = defaultHours("Pratyush");
const parul = defaultHours("Parul");

describe("working hours (the team's rules)", () => {
  it("Pratyush: 1:30–5 pm on weekdays, never in the 3:00–3:40 break", () => {
    expect(fitsHours(prat, at("2026-12-22T13:30:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-22T13:25:00"), 10)).toBe(false);
    expect(fitsHours(prat, at("2026-12-22T12:45:00"), 10)).toBe(false);
    expect(fitsHours(prat, at("2026-12-22T14:50:00"), 10)).toBe(true); // ends 3:00
    expect(fitsHours(prat, at("2026-12-22T14:55:00"), 10)).toBe(false); // runs into the break
    expect(fitsHours(prat, at("2026-12-22T15:30:00"), 10)).toBe(false);
    expect(fitsHours(prat, at("2026-12-22T15:40:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-22T16:50:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-22T16:55:00"), 10)).toBe(false);
  });
  it("Pratyush: Saturday 1:30–2:30, Sunday 1–3, Monday off", () => {
    expect(fitsHours(prat, at("2026-12-19T13:30:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-19T14:20:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-19T14:25:00"), 10)).toBe(false);
    expect(fitsHours(prat, at("2026-12-20T13:00:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-20T14:50:00"), 10)).toBe(true);
    expect(fitsHours(prat, at("2026-12-20T15:00:00"), 10)).toBe(false);
    expect(fitsHours(prat, at("2026-12-20T12:50:00"), 10)).toBe(false);
    expect(fitsHours(prat, at("2026-12-21T14:00:00"), 10)).toBe(false);
  });
  it("Parul: 12:30–5 pm Tue–Sun with the break; Monday off", () => {
    expect(fitsHours(parul, at("2026-12-19T12:30:00"), 10)).toBe(true);
    expect(fitsHours(parul, at("2026-12-19T16:50:00"), 10)).toBe(true);
    expect(fitsHours(parul, at("2026-12-19T15:10:00"), 10)).toBe(false);
    expect(fitsHours(parul, at("2026-12-20T12:30:00"), 10)).toBe(true);
    expect(fitsHours(parul, at("2026-12-20T15:40:00"), 10)).toBe(true);
    expect(fitsHours(parul, at("2026-12-21T13:00:00"), 10)).toBe(false);
  });
  it("someone with no hours set gets nothing; saved hours win over the defaults", () => {
    expect(fitsHours(defaultHours("Umer"), at("2026-12-22T14:00:00"), 10)).toBe(false);
    const h = readHours({ hosts: { "3": { days: [[], [{ from: "10:00", to: "11:00" }], [], [], [], [], []], breaks: [], dates: { "2026-12-21": [] } } } }, [
      { id: 3, name: "Umer" },
      { id: 1, name: "Pratyush" },
    ]);
    expect(fitsHours(h.hosts["3"], at("2026-12-28T10:00:00"), 10)).toBe(true);
    expect(fitsHours(h.hosts["3"], at("2026-12-21T10:00:00"), 10)).toBe(false); // day off exception
    expect(fitsHours(h.hosts["1"], at("2026-12-22T13:30:00"), 10)).toBe(true); // default kept
  });
  it("drops broken times", () => {
    const h = readHours({ hosts: { "1": { days: [[], [{ from: "17:00", to: "13:00" }, { from: "9:00", to: "x" }]], breaks: [] } } }, [{ id: 1, name: "Pratyush" }]);
    expect(h.hosts["1"].days[1]).toEqual([]);
  });
});

describe("pickSlot only offers slots inside working hours", () => {
  it("skips Day.Schedule's free slots outside the hours", () => {
    const avail: Availability = {
      slots: [{ date: "2026-12-21", hours: ["12:45", "13:20", "13:35", "15:05", "15:45"].map((t) => ({ time: `2026-12-22T${t}:00+05:30`, users: [85611] })) }],
    };
    const allowed = (_u: number, s: Date) => fitsHours(prat, s, 10);
    const got: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = pickSlot(avail, { notBefore: at("2026-12-22T09:00:00"), taken: new Set(), load: new Map(), allowed });
      if (!s) break;
      got.push(s.time.slice(11, 16));
      avail.slots[0].hours = avail.slots[0].hours.filter((h) => h.time !== s.time);
    }
    expect(got).toEqual(["13:35", "15:45"]);
  });
});

describe("pickSlot never overlaps one host's sessions", () => {
  it("on a 5-minute grid, books 10 minutes apart", () => {
    const hours = Array.from({ length: 12 }, (_, i) => ({ time: new Date(at("2026-12-22T13:30:00").getTime() + i * 5 * 60_000).toISOString(), users: [85611] }));
    const avail: Availability = { slots: [{ date: "2026-12-21", hours }] };
    const taken = new Set<string>();
    const got: string[] = [];
    for (;;) {
      const s = pickSlot(avail, { notBefore: at("2026-12-22T09:00:00"), taken, load: new Map(), minutes: 10 });
      if (!s) break;
      got.push(new Date(s.time).toISOString().slice(11, 16));
    }
    expect(got).toEqual(["08:00", "08:10", "08:20", "08:30", "08:40", "08:50"]);
  });
});

import { minusBreaks, toDayScheduleAvailability } from "./hours";

describe("hours → Day.Schedule", () => {
  it("cuts breaks out of a day", () => {
    expect(minusBreaks([{ from: "12:30", to: "17:00" }], [{ from: "15:00", to: "15:40" }])).toEqual([
      { from: "12:30", to: "15:00" },
      { from: "15:40", to: "17:00" },
    ]);
    expect(minusBreaks([{ from: "13:30", to: "14:30" }], [{ from: "15:00", to: "15:40" }])).toEqual([{ from: "13:30", to: "14:30" }]);
  });
  it("writes the week and future date exceptions", () => {
    const a = toDayScheduleAvailability(
      { days: [[{ from: "13:00", to: "15:00" }], [], [], [], [], [], []], breaks: [{ from: "15:00", to: "15:40" }], dates: { "2026-12-01": [], "2026-12-25": [] } },
      "2026-12-19",
    );
    expect(a[0]).toEqual({ day: "SUN", is_available: true, times: [{ start: "13:00", end: "15:00" }] });
    expect(a[1].is_available).toBe(false);
    expect(a.map((x) => x.day)).toContain("2026-12-25");
    expect(a.map((x) => x.day)).not.toContain("2026-12-01");
  });
});
