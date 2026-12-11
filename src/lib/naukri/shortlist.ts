/**
 * Shortlisting rules applied to a Naukri file before import: only shortlisted people are imported;
 * everyone else is counted and listed with the reason in the preview and in Upload History.
 *
 * Rules (editable in Settings → Shortlisting; stored in app_settings "shortlist_rules"):
 *   • Annual salary at least the role's minimum: HOS 20 LPA, ZBM 5 LPA (below it = not shortlisted).
 *   • Not from the Delhi NCR region (current location).
 *   • No freshers.
 *   • "Salary only" (Parijat): someone whose ONLY problem is a salary below the minimum (salary given,
 *     not Delhi NCR, not a fresher) is still not imported, but listed apart in the preview by salary
 *     range (HOS below 10 · 10–15 · 15–20 LPA; ZBM below 3 · 3–4 · 4–5 LPA) to tick and add by hand.
 * Pure functions, unit-tested.
 */
import type { CandidateInput, Role } from "./types";

export interface ShortlistRules {
  enabled: boolean;
  minLakhs: Record<Role, number>; // salary at least this (lakhs per year)
  excludeFreshers: boolean;
  excludedPlaces: string[]; // current location matching any of these = not shortlisted
  missingSalary: "reject" | "keep"; // no salary in the file
  reviewMinLakhs: Record<Role, number | null>; // salary from this up to the minimum can be picked by hand; null = off
}

/** The National Capital Region: Delhi, and the NCR districts of Haryana, Uttar Pradesh and Rajasthan. */
export const DELHI_NCR_PLACES = [
  // Delhi
  "Delhi", "New Delhi", "Delhi NCR", "NCR", "Dwarka", "Rohini", "Janakpuri", "Saket", "Pitampura", "Laxmi Nagar", "Narela",
  // Haryana
  "Gurugram", "Gurgaon", "Manesar", "Sohna", "Faridabad", "Ballabgarh", "Palwal", "Nuh", "Mewat", "Bahadurgarh", "Jhajjar",
  "Sonipat", "Sonepat", "Kundli", "Panipat", "Samalkha", "Rohtak", "Rewari", "Dharuhera", "Bhiwani", "Charkhi Dadri",
  "Mahendragarh", "Narnaul", "Jind", "Karnal",
  // Uttar Pradesh
  "Noida", "Greater Noida", "Gautam Buddh Nagar", "Gautam Buddha Nagar", "Ghaziabad", "Indirapuram", "Vaishali", "Loni",
  "Modinagar", "Muradnagar", "Hapur", "Meerut", "Bulandshahr", "Khurja", "Baghpat", "Muzaffarnagar", "Shamli",
  // Rajasthan
  "Alwar", "Bhiwadi", "Neemrana", "Bharatpur",
];

export const DEFAULT_SHORTLIST_RULES: ShortlistRules = {
  enabled: true,
  minLakhs: { HOS: 20, ZBM: 5 },
  excludeFreshers: true,
  excludedPlaces: DELHI_NCR_PLACES,
  missingSalary: "reject",
  reviewMinLakhs: { HOS: 0, ZBM: 0 }, // any salary below the minimum ("Salary only")
};

/** Settings value → rules (anything missing falls back to the defaults). */
export function readShortlistRules(value: unknown): ShortlistRules {
  const v = (value && typeof value === "object" ? value : {}) as Partial<ShortlistRules>;
  const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : d);
  return {
    enabled: typeof v.enabled === "boolean" ? v.enabled : DEFAULT_SHORTLIST_RULES.enabled,
    minLakhs: {
      HOS: num(v.minLakhs?.HOS, DEFAULT_SHORTLIST_RULES.minLakhs.HOS),
      ZBM: num(v.minLakhs?.ZBM, DEFAULT_SHORTLIST_RULES.minLakhs.ZBM),
    },
    excludeFreshers: typeof v.excludeFreshers === "boolean" ? v.excludeFreshers : DEFAULT_SHORTLIST_RULES.excludeFreshers,
    excludedPlaces: Array.isArray(v.excludedPlaces) ? v.excludedPlaces.filter((p): p is string => typeof p === "string" && !!p.trim()) : DELHI_NCR_PLACES,
    missingSalary: v.missingSalary === "keep" ? "keep" : "reject",
    // "Salary only" covers every salary below the minimum (a value saved for Marigold's 12–24 band is ignored).
    reviewMinLakhs: { HOS: 0, ZBM: 0 },
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The excluded place a location matches (whole words: "Noida, UP" → Noida; "Indore" → none). */
export function matchedPlace(location: string | null | undefined, places: string[]): string | null {
  if (!location) return null;
  const loc = ` ${norm(location)} `;
  // Longest first, so "Greater Noida" is reported rather than "Noida".
  for (const p of [...places].sort((a, b) => b.length - a.length)) {
    const n = norm(p);
    if (n && loc.includes(` ${n} `)) return p;
  }
  return null;
}

export function isFresher(c: Pick<CandidateInput, "total_exp_months" | "total_exp_text">): boolean {
  return c.total_exp_months === 0 || /fresher/i.test(c.total_exp_text ?? "");
}

const lakhs = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")} LPA`;

/** Why a candidate is not shortlisted for this role ([] = shortlisted). */
export function shortlistReasons(
  c: Pick<CandidateInput, "salary_lakhs" | "current_location" | "total_exp_months" | "total_exp_text">,
  role: Role,
  rules: ShortlistRules,
): string[] {
  if (!rules.enabled) return [];
  const reasons: string[] = [];
  const min = rules.minLakhs[role];
  if (c.salary_lakhs === null || c.salary_lakhs === undefined) {
    if (rules.missingSalary === "reject" && min > 0) reasons.push("Salary not given");
  } else if (c.salary_lakhs < min) reasons.push(`Salary ${lakhs(c.salary_lakhs)} (below ${lakhs(min)})`);
  const place = matchedPlace(c.current_location, rules.excludedPlaces);
  if (place) reasons.push(`Delhi NCR (${place})`);
  if (rules.excludeFreshers && isFresher(c)) reasons.push("Fresher");
  return reasons;
}

/**
 * True when the only reason against someone is a salary inside the role's review band
 * (e.g. HOS 12–24 LPA, not Delhi NCR, not a fresher): shown apart, to pick by hand.
 */
export function inReviewBand(
  c: Pick<CandidateInput, "salary_lakhs" | "current_location" | "total_exp_months" | "total_exp_text">,
  role: Role,
  rules: ShortlistRules,
): boolean {
  const from = rules.reviewMinLakhs[role];
  if (!rules.enabled || from === null || c.salary_lakhs === null || c.salary_lakhs === undefined) return false;
  if (c.salary_lakhs < from || c.salary_lakhs >= rules.minLakhs[role]) return false;
  const reasons = shortlistReasons(c, role, rules);
  return reasons.length === 1 && reasons[0].startsWith("Salary ");
}

/** "HOS 12–24 LPA" for the band of a role, or null when the role has none. */
export function reviewBandLabel(rules: ShortlistRules, role: Role): string | null {
  const from = rules.reviewMinLakhs[role];
  if (from === null || from >= rules.minLakhs[role]) return null;
  if (from === 0) return `${role} below ${lakhs(rules.minLakhs[role])}`;
  return `${role} ${Number.isInteger(from) ? from : from.toFixed(1)}–${Number.isInteger(rules.minLakhs[role]) ? rules.minLakhs[role] : rules.minLakhs[role].toFixed(1)} LPA`;
}

/** Where the "Salary only" ranges are cut, per role (lakhs). Cuts at or above the minimum are dropped. */
const RANGE_CUTS: Record<Role, number[]> = { HOS: [10, 15], ZBM: [3, 4] };

export interface SalaryRange {
  key: string;
  label: string; // "Below 10 LPA", "10–15 LPA", "15–20 LPA"
  from: number;
  to: number; // up to, not including
}

/** The salary ranges below a role's minimum, e.g. HOS (min 20): below 10 · 10–15 · 15–20. */
export function salaryRanges(role: Role, rules: ShortlistRules): SalaryRange[] {
  const min = rules.minLakhs[role];
  const cuts = RANGE_CUTS[role].filter((c) => c > 0 && c < min);
  const edges = [0, ...cuts, min];
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  return edges.slice(0, -1).map((from, i) => ({
    key: `${role}-${i}`,
    from,
    to: edges[i + 1],
    label: from === 0 ? `Below ${n(edges[i + 1])} LPA` : `${n(from)}–${n(edges[i + 1])} LPA`,
  }));
}

/** The range a salary falls in (below the minimum), or null. */
export function salaryRangeOf(role: Role, salary: number | null | undefined, rules: ShortlistRules): SalaryRange | null {
  if (salary === null || salary === undefined) return null;
  return salaryRanges(role, rules).find((r) => salary >= r.from && salary < r.to) ?? null;
}

/** Short summary for the preview, e.g. "HOS ≥ 24 LPA · ZBM ≥ 4 LPA · not Delhi NCR · no freshers". */
export function describeRules(r: ShortlistRules): string {
  return [
    `HOS ≥ ${lakhs(r.minLakhs.HOS)}`,
    `ZBM ≥ ${lakhs(r.minLakhs.ZBM)}`,
    r.excludedPlaces.length ? "not Delhi NCR" : null,
    r.excludeFreshers ? "no freshers" : null,
    r.missingSalary === "reject" ? "salary must be given" : null,
  ].filter(Boolean).join(" · ");
}
