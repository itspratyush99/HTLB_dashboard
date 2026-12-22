-- =====================================================================================
-- HTLB Candidate Tracker: 1:1s in-house with Zoom (release "Violet")
--
--   • zoom_connections: each interviewer's own Zoom (a Server-to-Server OAuth app on their account).
--     The client secret is stored encrypted by the server; nobody can read any of it from the browser:
--     no policies, so only the server (service key) touches this table.
--   • one_one_sessions.provider (zoom | dayschedule) and zoom_meeting_id: new sessions are Zoom
--     meetings made by the tracker; the ones already booked on Day.Schedule keep working until done.
-- Run once in Supabase → SQL Editor, AFTER 0024_reminders.sql. Safe to run more than once.
-- No candidate moves stage and no message is sent by running it.
-- =====================================================================================

create table if not exists public.zoom_connections (
  interviewer_id    bigint primary key references public.interviewers (id) on delete cascade,
  account_id        text not null,
  client_id         text not null,
  client_secret_enc text not null,           -- AES-256-GCM, key held by the server only
  host_email        text not null,           -- the Zoom login meetings are created under
  zoom_user_id      text,
  connected_by      uuid references public.profiles (id) on delete set null,
  connected_at      timestamptz not null default now(),
  last_ok_at        timestamptz,
  last_error        text
);
alter table public.zoom_connections enable row level security;
-- No policies on purpose: logins can't read or change it; the server's key can.
revoke all on public.zoom_connections from anon, authenticated;
grant select, insert, update, delete on public.zoom_connections to service_role;

alter table public.one_one_sessions
  add column if not exists provider text not null default 'dayschedule',
  add column if not exists zoom_meeting_id text;
alter table public.one_one_sessions drop constraint if exists one_one_sessions_provider_check;
alter table public.one_one_sessions add constraint one_one_sessions_provider_check check (provider in ('dayschedule', 'zoom'));
create unique index if not exists one_one_sessions_zoom_idx on public.one_one_sessions (zoom_meeting_id) where zoom_meeting_id is not null;
