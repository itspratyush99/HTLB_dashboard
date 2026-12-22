-- =====================================================================================
-- HTLB Candidate Tracker: 1-hour WhatsApp reminder before each 1:1 (release "Ushiki")
--
--   one_one_sessions.reminder_for: the session time the reminder was sent for. A session moved to
--   another time gets a new reminder for its new time; nobody gets two for the same time.
--   reminder_status: sent · failed · skipped (with reminder_error saying why).
-- Run once in Supabase → SQL Editor, AFTER 0023_reschedule.sql. Safe to run more than once.
-- Nothing is sent by running it.
-- =====================================================================================

alter table public.one_one_sessions
  add column if not exists reminder_for timestamptz,
  add column if not exists reminder_status text,
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists reminder_error text;

alter table public.one_one_sessions drop constraint if exists one_one_sessions_reminder_status_check;
alter table public.one_one_sessions add constraint one_one_sessions_reminder_status_check
  check (reminder_status is null or reminder_status in ('sent', 'failed', 'skipped'));

-- Sessions that start soon and haven't had a reminder for their time.
create index if not exists one_one_sessions_reminder_idx on public.one_one_sessions (start_at)
  where not canceled and outcome is null;
