import "server-only";
import { getCurrentProfile } from "@/lib/supabase/server";

/** Who sees what in the Sessions numbers: admins and team members everyone, an interviewer login only themselves. */
export async function sessionScope(): Promise<{ only: number | null; userId: string; isAdmin: boolean } | { error: string }> {
  const me = await getCurrentProfile();
  if (!me) return { error: "Sign in first." };
  if (me.is_admin || me.access === "full") return { only: null, userId: me.id, isAdmin: !!me.is_admin };
  if (me.interviewer_id) return { only: me.interviewer_id as number, userId: me.id, isAdmin: false };
  return { error: "Your login isn't linked to an interviewer yet. Ask an admin." };
}
