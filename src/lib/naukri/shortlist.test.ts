import { describe, expect, it } from "vitest";
import { DEFAULT_SHORTLIST_RULES as R, describeRules, inReviewBand, matchedPlace, readShortlistRules, salaryRangeOf, salaryRanges, shortlistReasons } from "./shortlist";

const c = (o: Partial<{ salary_lakhs: number | null; current_location: string | null; total_exp_months: number | null; total_exp_text: string | null }>) => ({
  salary_lakhs: 30, current_location: "Mumbai", total_exp_months: 60, total_exp_text: "5 Year(s) 0 Month(s)", ...o,
});

describe("shortlisting", () => {
  it("HOS above the 20 LPA cap is fine", () => {
    expect(shortlistReasons(c({ salary_lakhs: 30 }), "HOS", R)).toEqual([]);
    expect(shortlistReasons(c({ salary_lakhs: 24 }), "HOS", R)).toEqual([]);
  });
  it("ZBM needs at least 5 LPA", () => {
    expect(shortlistReasons(c({ salary_lakhs: 5 }), "ZBM", R)).toEqual([]);
    expect(shortlistReasons(c({ salary_lakhs: 4.6 }), "ZBM", R)).toEqual(["Salary 4.6 LPA (below 5 LPA)"]);
  });
  it("HOS needs at least 20 LPA; salary-only people below it can be picked by hand", () => {
    expect(shortlistReasons(c({ salary_lakhs: 20 }), "HOS", R)).toEqual([]);
    expect(shortlistReasons(c({ salary_lakhs: 19.5 }), "HOS", R)).toEqual(["Salary 19.5 LPA (below 20 LPA)"]);
    expect(inReviewBand(c({ salary_lakhs: 15 }), "HOS", R)).toBe(true);
    expect(inReviewBand(c({ salary_lakhs: 2 }), "HOS", R)).toBe(true);
    expect(inReviewBand(c({ salary_lakhs: 20 }), "HOS", R)).toBe(false); // shortlisted outright
    expect(inReviewBand(c({ salary_lakhs: 15, current_location: "Gurgaon" }), "HOS", R)).toBe(false); // NCR: never
    expect(inReviewBand(c({ salary_lakhs: 15, total_exp_text: "Fresher", total_exp_months: 0 }), "HOS", R)).toBe(false);
    expect(inReviewBand(c({ salary_lakhs: null }), "HOS", R)).toBe(false); // no salary: never
    expect(inReviewBand(c({ salary_lakhs: 4.5 }), "ZBM", R)).toBe(true);
    // A band saved in Settings for Marigold (12–24) is ignored.
    expect(readShortlistRules({ reviewMinLakhs: { HOS: 12, ZBM: null } }).reviewMinLakhs).toEqual({ HOS: 0, ZBM: 0 });
  });
  it("salary ranges below the minimum", () => {
    expect(salaryRanges("HOS", R).map((r) => r.label)).toEqual(["Below 10 LPA", "10–15 LPA", "15–20 LPA"]);
    expect(salaryRanges("ZBM", R).map((r) => r.label)).toEqual(["Below 3 LPA", "3–4 LPA", "4–5 LPA"]);
    expect([9.99, 10, 14.9, 15, 19.99].map((x) => salaryRangeOf("HOS", x, R)?.label)).toEqual(["Below 10 LPA", "10–15 LPA", "10–15 LPA", "15–20 LPA", "15–20 LPA"]);
    expect(salaryRangeOf("HOS", 20, R)).toBeNull();
    // A lower minimum drops cuts at or above it.
    expect(salaryRanges("HOS", { ...R, minLakhs: { HOS: 12, ZBM: 5 } }).map((r) => r.label)).toEqual(["Below 10 LPA", "10–12 LPA"]);
  });

  it("no salary = not shortlisted (setting)", () => {
    expect(shortlistReasons(c({ salary_lakhs: null }), "ZBM", R)).toEqual(["Salary not given"]);
    expect(shortlistReasons(c({ salary_lakhs: null }), "ZBM", { ...R, missingSalary: "keep" })).toEqual([]);
  });
  it("Delhi NCR in any spelling", () => {
    for (const [loc, place] of [
      ["Delhi", "Delhi"], ["New Delhi", "New Delhi"], ["Delhi / NCR", "Delhi NCR"], ["Gurgaon/Gurugram", "Gurugram"], ["Noida, Uttar Pradesh", "Noida"],
      ["Greater Noida", "Greater Noida"], ["GHAZIABAD", "Ghaziabad"], ["Faridabad", "Faridabad"], ["Sonipat", "Sonipat"], ["Manesar", "Manesar"],
      ["Meerut", "Meerut"], ["Bhiwadi", "Bhiwadi"], ["Gautam Buddh Nagar", "Gautam Buddh Nagar"],
    ])
      expect(matchedPlace(loc, R.excludedPlaces), loc).toBe(place);
    for (const loc of ["Mumbai", "Indore", "Dehradun", "Chandigarh", "Jaipur", "Delhite?", "Kolkata", "Nuhagaon", ""]) expect(matchedPlace(loc, R.excludedPlaces), loc).toBeNull();
    expect(shortlistReasons(c({ current_location: "Gurgaon" }), "HOS", R)).toEqual(["Delhi NCR (Gurgaon)"]);
  });
  it("no freshers", () => {
    expect(shortlistReasons(c({ total_exp_months: 0, total_exp_text: "Fresher" }), "ZBM", R)).toEqual(["Fresher"]);
    expect(shortlistReasons(c({ total_exp_months: null, total_exp_text: null }), "ZBM", R)).toEqual([]); // unknown = not treated as fresher
    expect(shortlistReasons(c({ total_exp_months: 0 }), "ZBM", { ...R, excludeFreshers: false })).toEqual([]);
  });
  it("lists every reason", () => {
    expect(shortlistReasons(c({ salary_lakhs: 10, current_location: "Noida", total_exp_months: 0 }), "HOS", R)).toEqual([
      "Salary 10 LPA (below 20 LPA)", "Delhi NCR (Noida)", "Fresher",
    ]);
  });
  it("rules can be switched off and read from Settings", () => {
    expect(shortlistReasons(c({ salary_lakhs: 1 }), "HOS", { ...R, enabled: false })).toEqual([]);
    expect(readShortlistRules(null)).toEqual(R);
    expect(readShortlistRules({ minLakhs: { HOS: 30 }, excludedPlaces: ["Pune"] })).toMatchObject({ minLakhs: { HOS: 30, ZBM: 5 }, excludedPlaces: ["Pune"], enabled: true });
    expect(describeRules(R)).toBe("HOS ≥ 20 LPA · ZBM ≥ 5 LPA · not Delhi NCR · no freshers · salary must be given");
  });
});
