import { describe, expect, it } from "vitest";
import type { HostHours } from "./hours";
import { pickSlot } from "./plan";
import { busyFromSessions, inHouseAvailability } from "./slots";

const week = (from: string, to: string): HostHours["days"] => [0, 1, 2, 3, 4, 5, 6].map((d) => (d === 1 ? [] : [{ from, to }]));
const parul: HostHours = { days: week("12:30", "17:00"), breaks: [{ from: "15:00", to: "15:40" }], dates: {} };
const pratyush: HostHours = { days: week("13:30", "17:00"), breaks: [{ from: "15:00", to: "15:40" }], dates: {} };
const FROM = new Date("2026-12-23T10:00:00+05:30"); // Wednesday

describe("inHouseAvailability", () => {
  it("starts at the hours, skips breaks and busy times", () => {
    const busy = busyFromSessions([{ interviewer_id: 2, start_at: "2026-12-23T12:30:00+05:30", end_at: "2026-12-23T12:40:00+05:30" }]);
    const a = inHouseAvailability({ hours: { "2": parul, "1": pratyush }, interviewers: [1, 2], busy, from: FROM, days: 0, minutes: 10 });
    const times = a.slots[0].hours;
    // 12:30 is taken: first free for Parul is 12:40.
    expect(new Date(times[0].time).toISOString()).toBe(new Date("2026-12-23T12:40:00+05:30").toISOString());
    expect(times[0].users).toEqual([2]);
    // Nothing between 14:51 and 15:39 (break).
    const inBreak = times.filter((h) => {
      const t = Date.parse(h.time);
      return t > Date.parse("2026-12-23T14:50:00+05:30") && t < Date.parse("2026-12-23T15:40:00+05:30");
    });
    expect(inBreak).toEqual([]);
    // 13:30 offered to both.
    expect(times.find((h) => Date.parse(h.time) === Date.parse("2026-12-23T13:30:00+05:30"))?.users).toEqual([1, 2]);
  });
  it("Monday off, and pickSlot shares between interviewers", () => {
    const a = inHouseAvailability({ hours: { "2": parul, "1": pratyush }, interviewers: [1, 2], busy: new Map(), from: new Date("2026-12-28T09:00:00+05:30"), days: 1, minutes: 10 });
    expect(a.slots.map((d) => d.date)).toEqual(["2026-12-29"]); // the 28th is a Monday
    const taken = new Set<string>();
    const load = new Map<string, number>();
    const notBefore = new Date("2026-12-29T13:30:00+05:30");
    const s1 = pickSlot(a, { notBefore, taken, load, minutes: 10 })!;
    const s2 = pickSlot(a, { notBefore, taken, load, minutes: 10 })!;
    expect(s1.start.getTime()).toBe(notBefore.getTime());
    expect(s2.start.getTime()).toBe(notBefore.getTime());
    expect(new Set([s1.userId, s2.userId])).toEqual(new Set([1, 2]));
  });
});
