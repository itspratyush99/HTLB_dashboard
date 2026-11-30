-- 0015: "Upload stage list" (e.g. everyone whose LOI was received → LOI Received).
-- Only adds the new upload kind; moves use the existing move_candidates. No data changes.
-- Safe to run once on top of 0001–0014.
alter table public.uploads drop constraint if exists uploads_kind_check;
alter table public.uploads add constraint uploads_kind_check
  check (kind in ('naukri', 'test_results', 'interviewer_list', 'stage_list'));
