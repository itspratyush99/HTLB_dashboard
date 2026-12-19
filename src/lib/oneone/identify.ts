/**
 * Who is this row of the test sheet in the tracker? (release "Sunflower")
 *
 * 1. Same role, same mobile (main or alternate)           → that candidate.
 * 2. Same role, same email (main or alternate)             → that candidate; the new mobile is saved as
 *                                                            their alternate mobile, so it matches next time.
 * 3. Only in the other role (same mobile or email)         → Review: "took the HOS test, but is in the
 *                                                            tracker as ZBM". Not added again.
 * 4. A name that is probably the same (same words in any   → Review: "probably the same person": an admin
 *    order, or one name inside the other) but no shared       says same person or different person.
 *    mobile or email
 * 5. Nobody like them                                     → added as a new candidate (as before).
 *
 * What an admin decided on the Review tab is followed: "new" adds them, "dismissed" leaves them out,
 * "same" saved their mobile on the chosen candidate (so rule 1 finds them).
 */
import type { Role } from "@/lib/naukri/types";
import type { FoundCandidate, TestRow } from "@/lib/test-results/parse";
import { namesLikelySame } from "@/lib/search";

/** From find_candidates_by_contact (0022_find_people.sql). */
export interface ContactCandidate extends FoundCandidate {
  name_norm: string | null;
  alternate_phone: string | null;
  email_norm: string | null;
  alternate_email: string | null;
  source: string | null;
}

/** From find_candidates_by_name_loose. */
export interface NameCandidate {
  query: string;
  id: string;
  role: Role;
  name: string;
  primary_phone: string | null;
  email_norm: string | null;
  stage_name: string;
}

export interface ReviewDraft {
  key: string;
  kind: "other_role" | "maybe_same";
  role: Role;
  title: string;
  details: {
    testRole: Role;
    row: { name: string | null; phone: string; email: string | null; status: string; percentage: number | null; submittedAt: string | null };
    matches: { id: string; name: string; role: Role; phone: string | null; email: string | null; stage: string; why: string }[];
  };
  candidate_ids: string[];
}

export interface Decision {
  status: "open" | "done" | "dismissed";
  decision: string | null;
}

export interface Identified {
  /** Matched candidates, with primary_phone set to the row's mobile (so the plans can key on it). */
  found: FoundCandidate[];
  /** Rows nobody in the tracker looks like: added as new. */
  toAdd: TestRow[];
  reviews: ReviewDraft[];
  /** Phones that wait for an admin (not added, not booked). */
  waiting: Set<string>;
  /** New mobile / email to keep on a candidate found by their other contact. */
  link: { candidateId: string; phone?: string; email?: string }[];
  /** Review items now settled by themselves (the person was found). */
  settled: string[];
}

export const reviewKey = (role: Role, phone: string) => `test:${role}:${phone}`;

const digits10 = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").slice(-10);

export function identifyRows(args: {
  rows: TestRow[];
  role: Role;
  emails: Map<string, string>;
  contacts: ContactCandidate[];
  names: NameCandidate[];
  decisions: Map<string, Decision>;
}): Identified {
  const out: Identified = { found: [], toAdd: [], reviews: [], waiting: new Set(), link: [], settled: [] };
  const other: Role = args.role === "HOS" ? "ZBM" : "HOS";

  for (const row of args.rows) {
    const key = reviewKey(args.role, row.phone);
    const decided = args.decisions.get(key);
    const email = args.emails.get(row.phone)?.toLowerCase() ?? null;
    const byPhone = (c: ContactCandidate) => c.primary_phone === row.phone || digits10(c.alternate_phone) === row.phone;
    const byEmail = (c: ContactCandidate) => !!email && (c.email_norm === email || (c.alternate_email ?? "").trim().toLowerCase() === email);

    const samePhone = args.contacts.filter((c) => c.role === args.role && byPhone(c));
    const sameEmail = samePhone.length ? [] : args.contacts.filter((c) => c.role === args.role && byEmail(c));
    const matched = samePhone.length ? samePhone : sameEmail;
    if (matched.length) {
      for (const c of matched) out.found.push({ ...c, primary_phone: row.phone });
      for (const c of sameEmail) if (c.primary_phone !== row.phone && !c.alternate_phone) out.link.push({ candidateId: c.id, phone: row.phone });
      if (decided?.status === "open") out.settled.push(key);
      continue;
    }

    const rowInfo = {
      name: row.name,
      phone: row.phone,
      email,
      status: row.testStatus,
      percentage: row.percentage,
      submittedAt: row.submittedAt,
    };

    // The admin already decided.
    if (decided && decided.status !== "open") {
      if (decided.decision === "new" && row.name) out.toAdd.push(row);
      else out.waiting.add(row.phone); // dismissed, or "same"/"switch_role" not visible yet
      continue;
    }

    const elsewhere = args.contacts.filter((c) => c.role === other && (byPhone(c) || byEmail(c)));
    if (elsewhere.length) {
      out.waiting.add(row.phone);
      out.reviews.push({
        key,
        kind: "other_role",
        role: args.role,
        title: `${row.name ?? row.phone} took the ${args.role} test but is in the tracker as ${other}`,
        details: {
          testRole: args.role,
          row: rowInfo,
          matches: elsewhere.map((c) => ({
            id: c.id,
            name: c.name,
            role: c.role,
            phone: c.primary_phone,
            email: c.email_norm,
            stage: c.stage_name,
            why: byPhone(c) ? "Same mobile" : "Same email",
          })),
        },
        candidate_ids: elsewhere.map((c) => c.id),
      });
      continue;
    }

    const alike = row.name
      ? args.names.filter((n) => n.query === row.name && n.primary_phone !== row.phone && namesLikelySame(row.name, n.name))
      : [];
    if (alike.length) {
      out.waiting.add(row.phone);
      out.reviews.push({
        key,
        kind: "maybe_same",
        role: args.role,
        title: `${row.name} (${row.phone}) may already be in the tracker with another mobile`,
        details: {
          testRole: args.role,
          row: rowInfo,
          matches: alike.map((n) => ({
            id: n.id,
            name: n.name,
            role: n.role,
            phone: n.primary_phone,
            email: n.email_norm,
            stage: n.stage_name,
            why: namesLikelySame(row.name, n.name) === "same_words" ? (n.name.toLowerCase() === (row.name ?? "").toLowerCase() ? "Same name" : "Same name, other order") : "Name is part of the other",
          })),
        },
        candidate_ids: alike.map((n) => n.id),
      });
      continue;
    }

    if (row.name) out.toAdd.push(row);
  }
  return out;
}
