/**
 * Day.Schedule → tracker (release "Rose"): every 1:1 session on Day.Schedule, also the ones booked by
 * hand or before the automation, is saved as a session in the tracker:
 *   • matched to the candidate by mobile, then email, then (only if unique) name, in the event's role;
 *   • its interviewer from the Day.Schedule host; cancelled ones are marked cancelled;
 *     a "no-show" on Day.Schedule becomes the No-show outcome (a button already pressed in the tracker wins);
 *   • upcoming sessions move the candidate to 1:1 Aligned with that interviewer (forward only);
 *     every matched session gives the candidate that interviewer if they had none.
 * Never sends a WhatsApp and never books anything. Safe to repeat (one row per Day.Schedule booking).
 */
import "server-only";
import type { Role } from "@/lib/naukri/types";
import { normaliseName } from "@/lib/naukri/clean";
import { findByNames, findByPhones } from "@/lib/test-results/apply";
import { mapLimit } from "@/lib/whatsapp/aisensy";
import {
  getBooking,
  hostOf,
  listBookings,
  type DsBooking,
} from "./dayschedule";
import { istDate } from "./plan";
import { insertSessions, updateSession } from "./session-db";
import type { SyncContext } from "./sync";

export interface ImportSummary {
  seen: number;
  added: number;
  updated: number;
  /** Already in the tracker exactly like on Day.Schedule. */
  unchanged: number;
  movedToAligned: number;
  notInTracker: { name: string; role: Role | null; at: string }[];
  errors: string[];
}

export const emptyImport = (): ImportSummary => ({
  seen: 0,
  added: 0,
  updated: 0,
  unchanged: 0,
  movedToAligned: 0,
  notInTracker: [],
  errors: [],
});

const tenDigits = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  const t = d.length > 10 ? d.slice(-10) : d;
  return /^[6-9]\d{9}$/.test(t) ? t : null;
};

export function roleOf(
  b: DsBooking,
  resources: Record<Role, number>,
): Role | null {
  const rid = Number(b.resource_id ?? b.resource?.resource_id);
  if (rid === resources.HOS) return "HOS";
  if (rid === resources.ZBM) return "ZBM";
  if (/\bHOS 1:1/i.test(b.subject ?? "")) return "HOS";
  if (/\bZBM 1:1/i.test(b.subject ?? "")) return "ZBM";
  return null;
}

/** "Name and HTLB Systems (Parul): HOS 1:1 Session" → "Name" (when the booking has no invitee). */
const nameFromSubject = (s: string | undefined) =>
  (s ?? "").split(/\s+and HTLB/i)[0].trim();

/** Saves one batch of Day.Schedule bookings as tracker sessions. */
export async function importBookings(
  ctx: SyncContext,
  bookings: DsBooking[],
  out: ImportSummary = emptyImport(),
): Promise<ImportSummary> {
  const { db, settings } = ctx;
  const ones = bookings.filter(
    (b) => b.booking_id && roleOf(b, settings.resources),
  );
  if (!ones.length) return out;
  out.seen += ones.length;

  // Sessions already in the tracker (by Day.Schedule booking).
  const ids = ones.map((b) => Number(b.booking_id));
  const { data: existing } = await db
    .from("one_one_sessions")
    .select(
      "id, dayschedule_booking_id, outcome, interviewer_id, dayschedule_user_id, start_at, end_at, join_url, canceled, whatsapp_status, whatsapp_sent_at",
    )
    .in("dayschedule_booking_id", ids);
  type Known = {
    id: string;
    outcome: string | null;
    interviewer_id: number | null;
    dayschedule_user_id: number | null;
    start_at: string;
    end_at: string | null;
    join_url: string | null;
    canceled: boolean;
    whatsapp_status: string;
    whatsapp_sent_at: string | null;
  };
  const known = new Map(
    (existing ?? []).map((e) => [Number(e.dayschedule_booking_id), e as Known]),
  );
  const same = (
    k: Known,
    c: {
      interviewer_id: number | null;
      dayschedule_user_id: number | null;
      start_at: string;
      end_at: string | null;
      join_url: string | null;
      canceled: boolean;
    },
  ) =>
    k.interviewer_id === c.interviewer_id &&
    Number(k.dayschedule_user_id) === Number(c.dayschedule_user_id) &&
    Date.parse(k.start_at) === Date.parse(c.start_at) &&
    (k.end_at ? Date.parse(k.end_at) : null) ===
      (c.end_at ? Date.parse(c.end_at) : null) &&
    (k.join_url ?? null) === (c.join_url ?? null) &&
    k.canceled === c.canceled;

  // The list may leave out the invitee: fetch those bookings in full.
  const full: DsBooking[] = await mapLimit(ones, 6, async (b) => {
    // Already in the tracker: no need for the invitee (it's only used to find the candidate).
    // Earlier sessions not in the tracker (history) aren't fetched on every run: the admin
    // history import in Settings → 1:1 brings those in. This keeps each sync quick enough to
    // reach the later pages, so moved sessions are always seen.
    if (
      known.has(Number(b.booking_id)) ||
      b.invitees?.[0]?.email ||
      b.invitees?.[0]?.phone ||
      (!ctx.importPast && Date.parse(b.start_at) < Date.now())
    )
      return b;
    try {
      return await getBooking(Number(b.booking_id));
    } catch (e) {
      out.errors.push(
        `#${b.booking_id}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return b;
    }
  });

  type Item = {
    b: DsBooking;
    role: Role;
    name: string;
    email: string | null;
    phone: string | null;
    candidateId?: string;
  };
  const items: Item[] = full.map((b) => {
    const inv = b.invitees?.[0];
    return {
      b,
      role: roleOf(b, settings.resources)!,
      name: (inv?.name || nameFromSubject(b.subject) || "Unknown")
        .replace(/\s+/g, " ")
        .trim(),
      email: inv?.email?.trim().toLowerCase() || null,
      phone: tenDigits((inv as { phone?: string } | undefined)?.phone),
    };
  });

  // Match: mobile → email → unique name, always in the event's role.
  const byPhone = await findByPhones(
    db,
    items.map((i) => i.phone).filter((p): p is string => !!p),
  );
  for (const it of items) {
    if (!it.phone) continue;
    const c = byPhone.find(
      (x) => x.primary_phone === it.phone && x.role === it.role,
    );
    if (c) it.candidateId = c.id;
  }
  const emails = [
    ...new Set(
      items.filter((i) => !i.candidateId && i.email).map((i) => i.email!),
    ),
  ];
  if (emails.length) {
    const { data } = await db
      .from("candidates")
      .select("id, role, email_norm")
      .in("email_norm", emails);
    for (const it of items) {
      if (it.candidateId || !it.email) continue;
      const c = (data ?? []).filter(
        (x) => x.email_norm === it.email && x.role === it.role,
      );
      if (c.length === 1) it.candidateId = c[0].id as string;
    }
  }
  for (const role of ["HOS", "ZBM"] as Role[]) {
    const left = items.filter((i) => !i.candidateId && i.role === role);
    if (!left.length) continue;
    const same = await findByNames(
      db,
      role,
      left.map((i) => normaliseName(i.name)),
    );
    for (const it of left) {
      const hits = same.filter((s) => s.name_norm === normaliseName(it.name));
      if (hits.length === 1) it.candidateId = hits[0].id;
    }
  }

  const now = Date.now();
  const inserts: Record<string, unknown>[] = [];
  const upcoming = new Map<number, string[]>(); // interviewer → candidates with an upcoming session
  const owners = new Map<number, string[]>(); // interviewer → candidates (give them one if they have none)
  for (const it of items) {
    const b = it.b;
    const dsUser = hostOf(b);
    const iv =
      ctx.interviewers.find(
        (i) => dsUser !== null && Number(i.dayschedule_user_id) === dsUser,
      ) ?? null;
    const canceled = /cancel/i.test(b.status ?? "");
    const noShow = /no.?show/i.test(b.status ?? "");
    const common = {
      interviewer_id: iv?.id ?? null,
      dayschedule_user_id: dsUser,
      start_at: new Date(b.start_at).toISOString(),
      end_at: b.end_at ? new Date(b.end_at).toISOString() : null,
      join_url: b.location?.join_url ?? null,
      canceled,
      updated_at: new Date().toISOString(),
    };
    const k = known.get(Number(b.booking_id));
    if (k) {
      const setNoShow = noShow && !k.outcome;
      // Moved on Day.Schedule after the tracker's WhatsApp went out (also when an earlier sync
      // already saw the new time): send it again with the new date and time.
      const lastMove = Math.max(
        0,
        ...(b.reschedules ?? []).map(
          (r) => Date.parse(r.rescheduled_at ?? "") || 0,
        ),
      );
      const resend =
        k.whatsapp_status === "sent" &&
        !canceled &&
        Date.parse(common.start_at) > now &&
        (Date.parse(common.start_at) !== Date.parse(k.start_at) ||
          (lastMove > 0 && lastMove > Date.parse(k.whatsapp_sent_at ?? "")));
      if (!setNoShow && !resend && same(k, common)) {
        out.unchanged++;
      } else {
        const error = await updateSession(db, k.id, {
          ...common,
          ...(noShow && !k.outcome
            ? { outcome: "no_show", outcome_at: new Date().toISOString() }
            : {}),
          // Moved to another time on Day.Schedule after the WhatsApp went out: send the
          // "rescheduled" message with the new date and time (only for upcoming sessions the tracker messaged).
          ...(resend
            ? {
                whatsapp_status: "waiting",
                whatsapp_kind: "rescheduled",
                whatsapp_sent_at: null,
                whatsapp_error: null,
                rescheduled_at: new Date().toISOString(),
              }
            : {}),
        });
        if (error) out.errors.push(`#${b.booking_id}: ${error}`);
        else out.updated++;
      }
    } else {
      if (!it.candidateId) {
        out.notInTracker.push({
          name: it.name,
          role: it.role,
          at: common.start_at,
        });
        continue;
      }
      inserts.push({
        ...common,
        candidate_id: it.candidateId,
        role: it.role,
        candidate_name: it.name,
        email: it.email,
        phone: it.phone,
        dayschedule_booking_id: Number(b.booking_id),
        source: "linked",
        whatsapp_status: "skipped",
        whatsapp_kind: "aligned",
        ...(noShow
          ? { outcome: "no_show", outcome_at: new Date().toISOString() }
          : {}),
      });
    }
    if (it.candidateId && iv && !canceled) {
      owners.set(iv.id, [...(owners.get(iv.id) ?? []), it.candidateId]);
      if (Date.parse(b.start_at) > now)
        upcoming.set(iv.id, [...(upcoming.get(iv.id) ?? []), it.candidateId]);
    }
  }
  for (let i = 0; i < inserts.length; i += 100) {
    const error = await insertSessions(db, inserts.slice(i, i + 100));
    if (error) out.errors.push(`Saving sessions: ${error}`);
    else out.added += Math.min(100, inserts.length - i);
  }

  // Candidates: their interviewer (if none yet), and 1:1 Aligned for upcoming sessions (forward only).
  for (const [ivId, cands] of owners) {
    await db
      .from("candidates")
      .update({ interviewer_id: ivId })
      .in("id", [...new Set(cands)])
      .is("interviewer_id", null);
  }
  if (ctx.alignedStageId && upcoming.size) {
    const { data: aligned } = await db
      .from("stages")
      .select("position")
      .eq("id", ctx.alignedStageId)
      .maybeSingle();
    const alignedPos = (aligned?.position as number | undefined) ?? Infinity;
    for (const [ivId, cands] of upcoming) {
      const { data: rows } = await db
        .from("candidates")
        .select("id, stage_id")
        .in("id", [...new Set(cands)]);
      const stageIds = [...new Set((rows ?? []).map((r) => r.stage_id))];
      const { data: st } = await db
        .from("stages")
        .select("id, position")
        .in("id", stageIds);
      const pos = new Map((st ?? []).map((s) => [s.id, s.position as number]));
      const behind = (rows ?? [])
        .filter((r) => (pos.get(r.stage_id) ?? 0) < alignedPos)
        .map((r) => r.id as string);
      if (behind.length) {
        const { error } = await db.rpc("move_candidates", {
          p_ids: behind,
          p_stage_id: ctx.alignedStageId,
          p_interviewer_id: ivId,
        });
        if (error) out.errors.push(`Moving to 1:1 Aligned: ${error.message}`);
        else out.movedToAligned += behind.length;
      }
    }
  }
  return out;
}

/**
 * Imports Day.Schedule bookings starting from `start` up to `end` (YYYY-MM-DD), page by page, until the
 * deadline. Answers where to continue (offset) when there is more.
 */
export async function importWindow(
  ctx: SyncContext,
  a: {
    start: string;
    end: string;
    offset?: number;
    deadline: number;
    out?: ImportSummary;
  },
) {
  const out = a.out ?? emptyImport();
  let offset = a.offset ?? 0;
  const limit = 50;
  for (;;) {
    if (Date.now() > a.deadline) return { out, done: false, offset };
    const page = await listBookings({
      start: a.start,
      end: a.end,
      offset,
      limit,
    });
    await importBookings(ctx, page, out);
    if (page.length < limit)
      return { out, done: true, offset: offset + page.length };
    offset += limit;
  }
}

export interface ReconcileSummary extends ImportSummary {
  /** Sessions the tracker had that Day.Schedule no longer has (deleted or cancelled there). */
  canceled: number;
}

/**
 * Makes the tracker match Day.Schedule for every session from 2 days ago onwards: new bookings are
 * added, moved ones get their new time, cancelled ones are marked cancelled, and tracker sessions that
 * Day.Schedule doesn't list any more are looked up one by one (moved far ahead, cancelled or deleted).
 * Reads every page (Day.Schedule gives 100 per page), so nothing is missed however many there are.
 */
export async function reconcileUpcoming(
  ctx: SyncContext,
  a: { daysBack?: number; daysAhead?: number; deadline?: number } = {},
): Promise<ReconcileSummary> {
  const now = Date.now();
  const from = new Date(now - (a.daysBack ?? 2) * 86_400_000);
  const to = new Date(now + (a.daysAhead ?? 60) * 86_400_000);
  const out: ReconcileSummary = { ...emptyImport(), canceled: 0 };
  const deadline = a.deadline ?? now + 25_000;

  const all: DsBooking[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await listBookings({ start: istDate(from), end: istDate(to), offset, limit: 100 });
    all.push(...page);
    if (page.length < 100 || Date.now() > deadline) break;
  }
  await importBookings(ctx, all, out);

  // Tracker sessions in the same window that Day.Schedule didn't list.
  const listed = new Set(all.map((b) => Number(b.booking_id)));
  const { data: ours } = await ctx.db
    .from("one_one_sessions")
    .select("id, dayschedule_booking_id")
    .eq("canceled", false)
    .not("dayschedule_booking_id", "is", null)
    .gte("start_at", `${istDate(from)}T00:00:00+05:30`)
    .lte("start_at", to.toISOString());
  const missing = (ours ?? []).filter((s) => !listed.has(Number(s.dayschedule_booking_id)));
  const found: DsBooking[] = [];
  for (const s of missing.slice(0, 40)) {
    if (Date.now() > deadline) break;
    try {
      found.push(await getBooking(Number(s.dayschedule_booking_id)));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/\b404\b|not found/i.test(msg)) {
        const err = await updateSession(ctx.db, s.id as string, { canceled: true, updated_at: new Date().toISOString() });
        if (err) out.errors.push(err);
        else out.canceled++;
      } else out.errors.push(`#${s.dayschedule_booking_id}: ${msg}`);
    }
  }
  if (found.length) await importBookings(ctx, found, out);
  return out;
}
