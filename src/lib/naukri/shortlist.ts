/**
 * Shortlisting rules applied to a Naukri file before import: only shortlisted people are imported;
 * everyone else is counted and listed with the reason in the preview and in Upload History.
 *
 * Rules (editable in Settings → Shortlisting; stored in app_settings "shortlist_rules"):
 *   • Annual salary at least the role's minimum: HOS 24 LPA, ZBM 4 LPA (below it = not shortlisted).
 *   • Not from the Delhi NCR region (current location).
 *   • No freshers.
 * Pure functions, unit-tested.
 */
import type { CandidateInput, Role } from "./types";

export interface ShortlistRules {
  enabled: boolean;
  minLakhs: Record<Role, number>; // salary at least this (lakhs per year)
  excludeFreshers: boolean;
  excludedPlaces: string[]; // current location matching any of these = not shortlisted
  missingSalary: "reject" | "keep"; // no salary in the file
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
  minLakhs: { HOS: 24, ZBM: 4 },
  excludeFreshers: true,
  excludedPlaces: DELHI_NCR_PLACES,
  missingSalary: "reject",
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
