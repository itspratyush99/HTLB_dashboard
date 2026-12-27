import { describe, expect, it } from "vitest";
import { FESTIVALS, SEASONS, greetingFor, seasonFor } from "./seasons";

const at = (d: string, t = "12:00") => new Date(`${d}T${t}:00+05:30`);

describe("seasonFor", () => {
  it("Christmas until 26 Dec, then New Year (naming the coming year) until 7 Jan", () => {
    expect(seasonFor(at("2026-12-20")).id).toBe("christmas");
    expect(seasonFor(at("2026-12-27")).id).toBe("newyear");
    expect(greetingFor(seasonFor(at("2026-12-27")), 0, at("2026-12-27"))).toBe("Happy New Year 2027!");
    expect(greetingFor(seasonFor(at("2027-01-03")), 0, at("2027-01-03"))).toBe("Happy New Year 2027!");
    expect(seasonFor(at("2027-01-08")).id).toBe("winter");
  });
  it("uses India time at the day change", () => {
    // 26 Dec 23:59 IST is still Christmas; 27 Dec 00:01 IST is New Year (18:31 UTC the day before)
    expect(seasonFor(at("2026-12-26", "23:59")).id).toBe("christmas");
    expect(seasonFor(new Date("2026-12-26T18:31:00Z")).id).toBe("newyear");
  });
  it("2027 festivals", () => {
    expect(seasonFor(at("2027-01-14")).id).toBe("sankranti");
    expect(seasonFor(at("2027-01-26")).id).toBe("republic");
    expect(seasonFor(at("2027-03-22")).id).toBe("holi");
    expect(seasonFor(at("2027-08-15")).id).toBe("independence");
    expect(seasonFor(at("2027-09-04")).id).toBe("ganesh");
    expect(seasonFor(at("2027-10-05")).id).toBe("navratri");
    expect(seasonFor(at("2027-10-29")).id).toBe("diwali");
  });
  it("seasons of the year between festivals", () => {
    expect(seasonFor(at("2027-02-10")).id).toBe("winter");
    expect(seasonFor(at("2027-04-10")).id).toBe("spring");
    expect(seasonFor(at("2027-06-10")).id).toBe("summer");
    expect(seasonFor(at("2027-07-20")).id).toBe("monsoon");
    expect(seasonFor(at("2027-11-20")).id).toBe("autumn");
  });
  it("a year without festival dates still has the fixed days and seasons", () => {
    expect(seasonFor(at("2031-08-15")).id).toBe("independence");
    expect(seasonFor(at("2031-03-22")).id).toBe("spring");
  });
  it("every festival entry points at a known season, inside its year, in order", () => {
    for (const [year, list] of Object.entries(FESTIVALS))
      for (const [id, from, to] of list) {
        expect(SEASONS[id], id).toBeTruthy();
        expect(from.startsWith(year) && to.startsWith(year) && from <= to).toBe(true);
      }
  });
});
