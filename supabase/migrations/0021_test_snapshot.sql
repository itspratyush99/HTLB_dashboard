-- =====================================================================================
-- HTLB Candidate Tracker: the Test tab follows the portal's sheet (release "Rose", part 2)
--
--   • test_snapshots: the latest counts and list of each test (ZBM / HOS), written by the
--     2-hourly sheet sync every time it runs, even when nobody changes stage. The Test tab shows
--     whichever is newer: this or the latest uploaded test file.
-- Run once in Supabase → SQL Editor, AFTER 0020_one_one.sql. Safe to run more than once.
-- =====================================================================================

create table if not exists public.test_snapshots (
  role      public.candidate_role primary key,
  taken_at  timestamptz not null default now(),
  source    text not null default 'Google Sheet',
  counts    jsonb not null default '{}',
  people    jsonb not null default '[]'
);

alter table public.test_snapshots enable row level security;
drop policy if exists "team reads test snapshots" on public.test_snapshots;
create policy "team reads test snapshots" on public.test_snapshots for select to authenticated using ((select public.is_full_member()));
-- Only the server's sync (service key) writes it.
grant select, insert, update on public.test_snapshots to service_role;
