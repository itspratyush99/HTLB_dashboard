import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Supabase client for server components, server actions and route handlers.
 * It acts as the logged-in user (via their session cookie), so Row Level Security applies.
 */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a server component: cookies are read-only there. The middleware refreshes them.
          }
        },
      },
    },
  );
}

export interface CurrentProfile {
  id: string;
  email: string;
  full_name: string;
  is_admin: boolean;
  is_active: boolean;
  access: "full" | "interviewer";
  interviewer_id: number | null;
  interviewer_name: string | null;
  can_send_email: boolean; // switched on by an admin (admins can always send)
}

/**
 * The logged-in team member's profile, or null if not logged in / not an active member.
 * Wrapped in cache(): the layout and the page share one lookup per page load.
 */
export const getCurrentProfile = cache(async (): Promise<CurrentProfile | null> => {
  const supabase = await createClient();
  // The middleware has already checked the login; getClaims() verifies the token again, normally without
  // a round trip to Supabase.
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return null;
  // Profile + interviewer name in one query. Older databases lack newer columns, so fall back step by step:
  // can_send_email arrives with 0016_mail.sql, access/interviewer_id with 0007_access_levels_and_delete.sql.
  type Row = Record<string, unknown> & { is_active?: boolean; is_admin?: boolean; access?: string; interviewer_id?: number | null; interviewer?: { name: string } | null; can_send_email?: boolean };
  const base = "id, email, full_name, is_admin, is_active";
  const access = "access, interviewer_id, interviewer:interviewers(name)";
  let data: Row | null = null;
  for (const columns of [`${base}, ${access}, can_send_email`, `${base}, ${access}`, base]) {
    const res = await supabase.from("profiles").select(columns).eq("id", userId).maybeSingle();
    if (!res.error) {
      data = res.data as Row | null;
      break;
    }
  }
  if (!data || !data.is_active) return null;
  const level = (data.access ?? "full") as CurrentProfile["access"];
  const { interviewer, ...rest } = data;
  return {
    ...rest,
    access: level,
    interviewer_id: data.interviewer_id ?? null,
    interviewer_name: level === "interviewer" ? (interviewer?.name ?? null) : null,
    can_send_email: !!data.is_admin || !!data.can_send_email,
  } as CurrentProfile;
});

/** What the logged-in person may see and do. Passed from server pages to client components. */
export type { Viewer } from "@/lib/viewer";
import type { Viewer } from "@/lib/viewer";

/** What the logged-in person may see and do (see lib/viewer.ts). */
export function toViewer(p: CurrentProfile | null): Viewer {
  const interviewerOnly = !!p && !p.is_admin && p.access === "interviewer";
  return {
    isAdmin: !!p?.is_admin,
    interviewerOnly,
    interviewerId: interviewerOnly ? p!.interviewer_id : null,
    interviewerName: interviewerOnly ? p!.interviewer_name : null,
    canSendEmail: !!p?.can_send_email,
  };
}

/** For the Mail pages: only people allowed to send email (admins, or switched on by an admin). */
export async function requireMailSender(): Promise<CurrentProfile> {
  const { redirect } = await import("next/navigation");
  const profile = await getCurrentProfile();
  if (!profile?.can_send_email) return redirect("/dashboard");
  return profile;
}

/** For pages interviewers may not open (uploads, settings): send them to the Dashboard. */
export async function requireFullMember() {
  const { redirect } = await import("next/navigation");
  const viewer = toViewer(await getCurrentProfile());
  if (viewer.interviewerOnly) redirect("/one-one"); // interviewer logins: their 1:1s and candidates only
  return viewer;
}
