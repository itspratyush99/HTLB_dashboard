import { describe, expect, it } from "vitest";
import { DEFAULT_SHORTLIST_RULES as R, describeRules, matchedPlace, readShortlistRules, shortlistReasons } from "./shortlist";

const c = (o: Partial<{ salary_lakhs: number | null; current_location: string | null; total_exp_months: number | null; total_exp_text: string | null }>) => ({
  salary_lakhs: 30, current_location: "Mumbai", total_exp_months: 60, total_exp_text: "5 Year(s) 0 Month(s)", ...o,
});

describe("shortlisting", () => {
  it("HOS needs at least 24 LPA", () => {
    expect(shortlistReasons(c({ salary_lakhs: 30 }), "HOS", R)).toEqual([]);
    expect(shortlistReasons(c({ salary_lakhs: 24 }), "HOS", R)).toEqual([]);
    expect(shortlistReasons(c({ salary_lakhs: 23.9 }), "HOS", R)).toEqual(["Salary 23.9 LPA (below 24 LPA)"]);
  });
  it("ZBM needs at least 4 LPA", () => {
    expect(shortlistReasons(c({ salary_lakhs: 4 }), "ZBM", R)).toEqual([]);
    expect(shortlistReasons(c({ salary_lakhs: 3.6 }), "ZBM", R)).toEqual(["Salary 3.6 LPA (below 4 LPA)"]);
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
      "Salary 10 LPA (below 24 LPA)", "Delhi NCR (Noida)", "Fresher",
    ]);
  });
  it("rules can be switched off and read from Settings", () => {
    expect(shortlistReasons(c({ salary_lakhs: 1 }), "HOS", { ...R, enabled: false })).toEqual([]);
    expect(readShortlistRules(null)).toEqual(R);
    expect(readShortlistRules({ minLakhs: { HOS: 30 }, excludedPlaces: ["Pune"] })).toMatchObject({ minLakhs: { HOS: 30, ZBM: 4 }, excludedPlaces: ["Pune"], enabled: true });
    expect(describeRules(R)).toBe("HOS ≥ 24 LPA · ZBM ≥ 4 LPA · not Delhi NCR · no freshers · salary must be given");
  });
});
