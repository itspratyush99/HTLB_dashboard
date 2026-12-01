import { describe, expect, it } from "vitest";
import { isNight, nextSwitch, resolveDark, sunTimes, themeBootScript, DEFAULT_PLACE } from "./theme";

const ist = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

describe("sun times", () => {
  it("New Delhi, 1 Dec 2026: sunrise ~6:58, sunset ~17:24 IST", () => {
    const t = sunTimes(new Date("2026-12-01T06:30:00Z"), 28.6139, 77.209)!;
    const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    expect(Math.abs(mins(ist(t.sunrise)) - mins("06:58"))).toBeLessThanOrEqual(3);
    expect(Math.abs(mins(ist(t.sunset)) - mins("17:24"))).toBeLessThanOrEqual(3);
  });
  it("Mumbai, 21 Jun 2026: sunrise ~6:02, sunset ~19:17 IST", () => {
    const t = sunTimes(new Date("2026-06-21T06:30:00Z"), 19.076, 72.8777)!;
    expect(ist(t.sunrise) >= "05:59" && ist(t.sunrise) <= "06:05").toBe(true);
    expect(ist(t.sunset) >= "19:14" && ist(t.sunset) <= "19:20").toBe(true);
  });
  it("is night before sunrise and after sunset", () => {
    const { lat, lon } = DEFAULT_PLACE;
    expect(isNight(new Date("2026-12-01T00:30:00Z"), lat, lon)).toBe(true); // 06:00 IST
    expect(isNight(new Date("2026-12-01T06:30:00Z"), lat, lon)).toBe(false); // 12:00 IST
    expect(isNight(new Date("2026-12-01T12:30:00Z"), lat, lon)).toBe(true); // 18:00 IST
    expect(isNight(new Date("2026-12-01T19:30:00Z"), lat, lon)).toBe(true); // 01:00 IST next day
  });
  it("uses the local day early in the morning and late at night", () => {
    const { lat, lon } = DEFAULT_PLACE;
    // 06:40 IST (01:10 UTC): today's sunrise is still ahead.
    expect(ist(sunTimes(new Date("2026-12-01T01:10:00Z"), lat, lon)!.sunrise)).toMatch(/^0(6:5|7:0)/);
    expect(sunTimes(new Date("2026-12-01T01:10:00Z"), lat, lon)!.sunrise.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(isNight(new Date("2026-12-01T01:10:00Z"), lat, lon)).toBe(true); // 06:40
    expect(isNight(new Date("2026-12-01T01:40:00Z"), lat, lon)).toBe(false); // 07:10
    expect(ist(nextSwitch(new Date("2026-12-01T01:10:00Z"), lat, lon)!)).toMatch(/^0(6:5|7:0)/);
    // 23:30 IST (18:00 UTC): still the same evening; next switch is tomorrow's sunrise.
    expect(isNight(new Date("2026-12-01T18:00:00Z"), lat, lon)).toBe(true);
    expect(nextSwitch(new Date("2026-12-01T18:00:00Z"), lat, lon)!.toISOString().slice(0, 10)).toBe("2026-12-02");
  });
  it("is right at every hour of a day", () => {
    const { lat, lon } = DEFAULT_PLACE;
    const darkHours = Array.from({ length: 24 }, (_, h) => h).filter((h) => isNight(new Date(Date.UTC(2026, 11, 1, h, 0) - 5.5 * 3600000), lat, lon));
    expect(darkHours).toEqual([0, 1, 2, 3, 4, 5, 6, 18, 19, 20, 21, 22, 23]); // IST hours: dark before ~6:56 and from ~17:24
  });
  it("next switch is the coming sunset or sunrise", () => {
    const { lat, lon } = DEFAULT_PLACE;
    expect(ist(nextSwitch(new Date("2026-12-01T06:30:00Z"), lat, lon)!)).toMatch(/^17:2/);
    expect(ist(nextSwitch(new Date("2026-12-01T13:00:00Z"), lat, lon)!)).toMatch(/^0(6:5|7:0)/);
  });
  it("modes", () => {
    const noon = new Date("2026-12-01T06:30:00Z");
    expect(resolveDark("light", noon, DEFAULT_PLACE)).toBe(false);
    expect(resolveDark("dark", noon, DEFAULT_PLACE)).toBe(true);
    expect(resolveDark("auto", noon, DEFAULT_PLACE)).toBe(false);
  });
  it("boot script is valid JavaScript", () => {
    expect(() => new Function(themeBootScript())).not.toThrow();
  });
});
