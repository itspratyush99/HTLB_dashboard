-- =====================================================================================
-- HTLB Candidate Tracker: Reschedule button and three kinds of 1:1 WhatsApp (release "Tulip")
--
--   • one_one_sessions.whatsapp_kind: which message the session gets next:
--       aligned (first booking) · rescheduled (moved to another time) · rebooked (after a no-show).
--   • reschedule_count / rescheduled_at / rescheduled_by: how often and when a session was moved.
--   • set_one_one_outcome(): unchanged, still the only way logins mark a session.
-- Run once in Supabase → SQL Editor, AFTER 0022_find_people.sql. Safe to run more than once.
-- No candidate moves stage and no message is sent by running it.
-- =====================================================================================

alter table public.one_one_sessions
  add column if not exists whatsapp_kind text,
  add column if not exists reschedule_count int not null default 0,
  add column if not exists rescheduled_at timestamptz,
  add column if not exists rescheduled_by uuid references public.profiles (id) on delete set null;

alter table public.one_one_sessions drop constraint if exists one_one_sessions_whatsapp_kind_check;
alter table public.one_one_sessions add constraint one_one_sessions_whatsapp_kind_check
  check (whatsapp_kind is null or whatsapp_kind in ('aligned', 'rescheduled', 'rebooked'));

-- Earlier sessions: rebooked ones were rebooked, the rest were first bookings.
update public.one_one_sessions set whatsapp_kind = case when source = 'rebook' then 'rebooked' else 'aligned' end
where whatsapp_kind is null;

create index if not exists one_one_sessions_rebook_of_idx on public.one_one_sessions (rebook_of) where rebook_of is not null;
