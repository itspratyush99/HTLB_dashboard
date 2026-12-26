-- =====================================================================================
-- HTLB Candidate Tracker: Sessions calculator (release "Zinnia")
--
--   • one_one_session_moves: every time a 1:1 is moved (another time and/or another interviewer)
--     we keep who it was with, when, and the result it had. Rescheduling a session that was marked
--     No-show reuses the same session, so without this the No-show (and Parul's name) was lost.
--   • Past No-shows that were rescheduled before this log existed are recovered from the Activity
--     Log ("moved to No-show" with that interviewer), marked source = 'recovered'.
-- Read only by the server (service key): RLS on, no policies.
-- Run once in Supabase → SQL Editor, AFTER 0026_starred.sql. Safe to run more than once.
-- No candidate moves stage and no message is sent by running it.
-- =====================================================================================

create table if not exists public.one_one_session_moves (
  id                   bigint generated always as identity primary key,
  session_id           uuid references public.one_one_sessions (id) on delete set null,
  candidate_id         uuid references public.candidates (id) on delete cascade,
  role                 text,
  from_interviewer_id  bigint references public.interviewers (id) on delete set null,
  to_interviewer_id    bigint references public.interviewers (id) on delete set null,
  from_start           timestamptz,
  to_start             timestamptz,
  from_outcome         text check (from_outcome is null or from_outcome in ('selected', 'rejected', 'no_show')),
  moved_at             timestamptz not null default now(),
  moved_by             uuid references public.profiles (id) on delete set null,
  source               text not null default 'move' check (source in ('move', 'recovered')),
  activity_id          bigint unique
);
create index if not exists one_one_session_moves_from_start_idx on public.one_one_session_moves (from_start);
create index if not exists one_one_session_moves_candidate_idx on public.one_one_session_moves (candidate_id);
alter table public.one_one_session_moves enable row level security;

-- Recover lost No-shows: the candidate was moved to No-show with an interviewer, but none of their
-- sessions with that interviewer still says No-show (it was reused by a reschedule).
insert into public.one_one_session_moves (candidate_id, role, from_interviewer_id, from_start, from_outcome, moved_at, moved_by, source, activity_id)
select l.candidate_id, l.role::text, coalesce(l.from_interviewer_id, l.to_interviewer_id), l.at, 'no_show', l.at, l.user_id, 'recovered', l.id
from public.activity_log l
join public.stages st on st.id = l.to_stage_id and lower(st.name) in ('no-show', 'no show')
where l.action = 'stage_change'
  and l.candidate_id is not null
  and coalesce(l.from_interviewer_id, l.to_interviewer_id) is not null
  and not exists (
    select 1 from public.one_one_sessions s
    where s.candidate_id = l.candidate_id
      and s.interviewer_id = coalesce(l.from_interviewer_id, l.to_interviewer_id)
      and s.outcome = 'no_show'
  )
  -- the No-show was not undone straight away (moved back out within 10 minutes)
  and not exists (
    select 1 from public.activity_log u
    where u.candidate_id = l.candidate_id and u.action = 'stage_change'
      and u.from_stage_id = l.to_stage_id and u.at > l.at and u.at < l.at + interval '10 minutes'
  )
on conflict (activity_id) do nothing;
