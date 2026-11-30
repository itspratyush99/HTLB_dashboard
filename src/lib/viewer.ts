/** Client-safe copy of the Viewer shape (the server helper lives in lib/supabase/server.ts). */
export interface Viewer {
  isAdmin: boolean;
  interviewerOnly: boolean;
  interviewerId: number | null;
  interviewerName: string | null;
  canSendEmail: boolean; // may open the Mail page and send emails
}

export const FULL_VIEWER: Viewer = { isAdmin: false, interviewerOnly: false, interviewerId: null, interviewerName: null, canSendEmail: false };
