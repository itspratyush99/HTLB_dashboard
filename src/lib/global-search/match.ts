/**
 * Global search: find the people in an uploaded list (or pasted lines) in the tracker.
 *
 * Found (ticked for export by default):
 *   • same mobile • same email • same name (only one person with that name in a role)
 * Possible (shown, not ticked):
 *   • same first + last name, middle name differs            ("Prashant Kale" ~ "Prashant Suresh Kale")
 *   • similar spelling of the whole name                     ("Subhasish Datta" ~ "Shubhasish Dutta")
 *   • same surname, similar first name                       ("Rahul Sharma" ~ "Rahool Sharma")
 *   • same first name, similar surname                       ("Nikhil Dixit" ~ "Nikhil Dikshit")
 *   • same email username at another domain                  (ravi.k@gmail.com ~ ravi.k@yahoo.com)
 *   • same words in another order                            ("Gundla Geetha" ~ "Geetha Gundla")
 *   • one name inside the other (2+ words in common)         ("Amit Kumar" ~ "Amit Kumar Sharma")
 *   • mobile one digit different                             (typo in the number)
 *   • same name, but more than one person has it
 * Pure functions, unit-tested.
 */
import { namesLikelySame } from "@/lib/search";
import type { ListRow } from "@/lib/interview-list/parse";
import type { Role } from "@/lib/naukri/types";
import type { SheetData } from "@/lib/naukri/read";

export interface IndexedCandidate {
  id: string;
  role: Role;
  name: string;
  name_norm: string | null;
  primary_phone: string | null;
  email_norm: string | null;
  current_location: string | null;
  stage_id: number;
  stage_name: string;
  interviewer_name: string | null;
}

export type Reason =
  | "Mobile" | "Email" | "Name"
  | "Middle name differs" | "Similar spelling" | "Same surname, similar first name" | "Same first name, similar surname"
  | "Same email username" | "Mobile 1 digit different" | "Same name (several people)" | "Same name, other order" | "Name is part of the other";

export interface Hit {
  candidate: IndexedCandidate;
  reasons: Reason[];
  sure: boolean;
  score: number; // 0–100, for ordering
}

export interface RowResult {
  row: ListRow;
  hits: Hit[]; // best first
  status: "found" | "possible" | "not found";
}

/** Similarity 0–1 between two strings (1 = identical), from the edit distance. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

const words = (n: string | null) => (n ?? "").split(" ").filter(Boolean);
const oneDigitOff = (a: string, b: string) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
const local = (email: string | null) => (email && email.includes("@") ? email.split("@")[0] : null);

const SURE: Reason[] = ["Mobile", "Email", "Name"];
const WEIGHT: Record<Reason, number> = {
  Mobile: 100, Email: 95, Name: 90, "Middle name differs": 70, "Similar spelling": 65, "Same surname, similar first name": 55,
  "Same first name, similar surname": 55, "Same email username": 60, "Mobile 1 digit different": 50, "Same name (several people)": 75, "Same name, other order": 80, "Name is part of the other": 60,
};

/** Builds lookups once, so a list of thousands of rows is quick. */
export function buildIndex(candidates: IndexedCandidate[]) {
  const by = <K extends string>(key: (c: IndexedCandidate) => K | null | undefined) => {
    const m = new Map<string, IndexedCandidate[]>();
    for (const c of candidates) {
      const k = key(c);
      if (k) m.set(k, [...(m.get(k) ?? []), c]);
    }
    return m;
  };
  return {
    candidates,
    byPhone: by((c) => c.primary_phone),
    byEmail: by((c) => c.email_norm),
    byName: by((c) => c.name_norm),
    byLocal: by((c) => local(c.email_norm)),
    byFirst: by((c) => words(c.name_norm)[0]),
    byLast: by((c) => words(c.name_norm).at(-1)),
  };
}
export type SearchIndex = ReturnType<typeof buildIndex>;

export function searchRow(row: ListRow, idx: SearchIndex, opts: { role?: Role | null } = {}): RowResult {
  const hits = new Map<string, Hit>();
  const add = (c: IndexedCandidate, reason: Reason) => {
    if (opts.role && c.role !== opts.role) return;
    const h = hits.get(c.id) ?? { candidate: c, reasons: [], sure: false, score: 0 };
    if (!h.reasons.includes(reason)) h.reasons.push(reason);
    h.sure = h.reasons.some((r) => SURE.includes(r));
    h.score = Math.max(...h.reasons.map((r) => WEIGHT[r])) + Math.min(h.reasons.length - 1, 3) * 3;
    hits.set(c.id, h);
  };

  if (row.phone) for (const c of idx.byPhone.get(row.phone) ?? []) add(c, "Mobile");
  if (row.emailNorm) for (const c of idx.byEmail.get(row.emailNorm) ?? []) add(c, "Email");
  const name = row.nameNorm;
  const w = words(name);
  if (name) {
    const same = (idx.byName.get(name) ?? []).filter((c) => !opts.role || c.role === opts.role);
    // A name shared by several people in one role isn't proof on its own.
    const perRole = new Map<string, number>();
    for (const c of same) perRole.set(c.role, (perRole.get(c.role) ?? 0) + 1);
    for (const c of same) add(c, (perRole.get(c.role) ?? 0) > 1 ? "Same name (several people)" : "Name");
  }

  // Possible matches only when nothing certain was found for this row.
  const certain = [...hits.values()].some((h) => h.sure);
  if (!certain) {
    if (w.length) {
      const first = w[0];
      const last = w.at(-1)!;
      const seen = new Set<string>();
      const pool = [...(idx.byFirst.get(first) ?? []), ...(idx.byLast.get(last) ?? [])];
      // Similar spelling needs a wider pool: same first letter of first and last name.
      for (const c of idx.candidates) {
        const cw = words(c.name_norm);
        if (cw.length && cw[0][0] === first[0] && cw.at(-1)![0] === last[0]) pool.push(c);
      }
      // Same words in another order, or one name inside the other: any first word of theirs.
      for (const t of w) pool.push(...(idx.byFirst.get(t) ?? []), ...(idx.byLast.get(t) ?? []));
      for (const c of pool) {
        if (seen.has(c.id) || c.name_norm === name) continue;
        seen.add(c.id);
        const cw = words(c.name_norm);
        if (!cw.length) continue;
        const cFirst = cw[0], cLast = cw.at(-1)!;
        const alike = namesLikelySame(name, c.name_norm);
        if (alike === "same_words") add(c, "Same name, other order");
        else if (alike === "part_of" && !(cFirst === first && cLast === last)) add(c, "Name is part of the other");
        else if (w.length > 1 && cw.length > 1 && cFirst === first && cLast === last) add(c, "Middle name differs");
        else if (similarity(name!, c.name_norm!) >= 0.85 && Math.min(name!.length, c.name_norm!.length) >= 6) add(c, "Similar spelling");
        // Spelling variants (Rahool/Rahul, Dixit/Dikshit): same first letter and broadly similar.
        else if (w.length > 1 && cw.length > 1 && cLast === last && cFirst !== first && first.length >= 3 && cFirst[0] === first[0] && similarity(first, cFirst) >= 0.55) add(c, "Same surname, similar first name");
        else if (w.length > 1 && cw.length > 1 && cFirst === first && cLast !== last && last.length >= 3 && cLast[0] === last[0] && similarity(last, cLast) >= 0.55) add(c, "Same first name, similar surname");
      }
    }
    const lp = local(row.emailNorm);
    if (lp && lp.length >= 5) for (const c of idx.byLocal.get(lp) ?? []) if (c.email_norm !== row.emailNorm) add(c, "Same email username");
    if (row.phone)
      for (const c of idx.candidates) if (c.primary_phone && c.primary_phone !== row.phone && oneDigitOff(c.primary_phone, row.phone)) add(c, "Mobile 1 digit different");
  }

  const list = [...hits.values()].sort((a, b) => Number(b.sure) - Number(a.sure) || b.score - a.score).slice(0, 5);
  return { row, hits: list, status: list.some((h) => h.sure) ? "found" : list.length ? "possible" : "not found" };
}

/** Lines pasted into the box: each can be a name, a mobile, an email, or "Name, mobile, email". */
export function parsePastedLines(text: string): SheetData {
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const parts = line.split(/[,\t;|]/).map((p) => p.trim()).filter(Boolean);
      const v: Record<string, string | null> = { Name: null, Mobile: null, Email: null };
      for (const p of parts) {
        if (/@/.test(p)) v.Email ??= p;
        else if ((p.replace(/\D/g, "").length >= 10) && /^[+\d\s().-]+$/.test(p)) v.Mobile ??= p;
        else v.Name = v.Name ? `${v.Name} ${p}` : p;
      }
      return { rowNumber: i + 1, values: v, links: {} };
    });
  return { headers: ["Name", "Mobile", "Email"], rows };
}
