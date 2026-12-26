/**
 * Saving a 1:1 session row. Columns added by 0023_reschedule.sql (whatsapp_kind, reschedule_count,
 * rescheduled_at, rescheduled_by) are dropped and the save retried when that file hasn't been run yet,
 * so nothing breaks before it is.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

const NEW_COLUMNS = ["whatsapp_kind", "reschedule_count", "rescheduled_at", "rescheduled_by"];

const missingColumn = (msg: string) => /column .* (does not exist|of relation)|could not find the '.*' column/i.test(msg);

const strip = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !NEW_COLUMNS.includes(k)));

export async function updateSession(db: SupabaseClient, id: string, patch: Record<string, unknown>): Promise<string | null> {
  const { error } = await db.from("one_one_sessions").update(patch).eq("id", id);
  if (!error) return null;
  if (!missingColumn(error.message)) return error.message;
  const retry = await db.from("one_one_sessions").update(strip(patch)).eq("id", id);
  return retry.error?.message ?? null;
}

export async function insertSessions(db: SupabaseClient, rows: Record<string, unknown>[]): Promise<string | null> {
  const { error } = await db.from("one_one_sessions").insert(rows);
  if (!error) return null;
  if (!missingColumn(error.message)) return error.message;
  const retry = await db.from("one_one_sessions").insert(rows.map(strip));
  return retry.error?.message ?? null;
}

/** Keep a record of a 1:1 being moved (Sessions calculator). Never blocks the move itself. */
export async function logMove(
  db: SupabaseClient,
  m: {
    session_id: string;
    candidate_id: string;
    role: string | null;
    from_interviewer_id: number | null;
    to_interviewer_id: number | null;
    from_start: string;
    to_start: string;
    from_outcome: string | null;
    moved_by: string | null;
  },
): Promise<void> {
  try {
    await db.from("one_one_session_moves").insert({ ...m, source: "move" });
  } catch {
    /* table not there yet (0027 not run): the move still happens */
  }
}
