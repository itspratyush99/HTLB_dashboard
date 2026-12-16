-- =====================================================================================
-- HTLB Candidate Tracker: automatic 1:1 sessions (release "Rose")
--
--   • one_one_sessions: one row per 1:1 booked on Day.Schedule (by the automatic sync or "Rebook"),
--     with the interviewer, time, Zoom link, outcome and the WhatsApp sent about it.
--   • one_one_runs: a short record of each automatic sync (Settings → 1:1 shows the latest).
--   • Interviewers get their Day.Schedule host id and the login that sees their sessions.
--   • New stages: Selected (after 1:1 Aligned), Rejected and No-show (at the end).
--   • set_one_one_outcome(): Selected / Rejected / No-show buttons on the 1:1 Aligned tab.
--   • The sync runs on the server with the service key; team-only database functions accept it.
-- Run once in Supabase → SQL Editor, AFTER 0019_email_types.sql. Safe to run more than once.
-- No candidate moves stage by running it.
-- =====================================================================================

-- 0. The server's automatic sync (service key) counts as a team member --------------------------
--    The service key already bypasses row security; this only lets it call the same functions
--    the upload screens use (move candidates, add people from a test file). Logins are unchanged.
create or replace function public.is_service_call()
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '') = 'service_role';
$$;

create or replace function public.is_team_member()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_service_call() or exists (select 1 from public.profiles where id = auth.uid() and is_active);
$$;

create or replace function public.is_full_member()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_service_call()
      or exists (select 1 from public.profiles where id = auth.uid() and is_active and (is_admin or access = 'full'));
$$;

-- 1. Stages -----------------------------------------------------------------------------------
do $$
declare
  v_pos int;
  v_max int;
begin
  if not exists (select 1 from public.stages where lower(name) = 'selected') then
    select position into v_pos from public.stages where name = '1:1 Aligned' order by position limit 1;
    if v_pos is null then
      select max(position) into v_pos from public.stages;
    end if;
    update public.stages set position = position + 1 where position > v_pos;
    insert into public.stages (name, position, color, is_default, requires_interviewer)
    values ('Selected', v_pos + 1, '#16a34a', false, false);
  end if;
  if not exists (select 1 from public.stages where lower(name) = 'rejected') then
    select coalesce(max(position), 0) into v_max from public.stages;
    insert into public.stages (name, position, color, is_default, requires_interviewer)
    values ('Rejected', v_max + 1, '#dc2626', false, false);
  end if;
  if not exists (select 1 from public.stages where lower(replace(name, '-', ' ')) in ('no show', 'noshow')) then
    select coalesce(max(position), 0) into v_max from public.stages;
    insert into public.stages (name, position, color, is_default, requires_interviewer)
    values ('No-show', v_max + 1, '#9ca3af', false, false);
  end if;
end $$;

insert into public.app_settings (key, value)
select 'oneone_aligned_stage_id', to_jsonb(id) from public.stages where name = '1:1 Aligned' order by position limit 1
on conflict (key) do nothing;
insert into public.app_settings (key, value)
select 'oneone_selected_stage_id', to_jsonb(id) from public.stages where lower(name) = 'selected' order by position limit 1
on conflict (key) do nothing;
insert into public.app_settings (key, value)
select 'oneone_rejected_stage_id', to_jsonb(id) from public.stages where lower(name) = 'rejected' order by position limit 1
on conflict (key) do nothing;
insert into public.app_settings (key, value)
select 'oneone_noshow_stage_id', to_jsonb(id) from public.stages where lower(replace(name, '-', ' ')) in ('no show', 'noshow') order by position limit 1
on conflict (key) do nothing;

-- 2. Interviewers: Day.Schedule host + the login that sees their sessions ------------------------
alter table public.interviewers
  add column if not exists dayschedule_user_id bigint,
  add column if not exists profile_id uuid references public.profiles (id) on delete set null,
  -- Gets automatic 1:1 bookings. Off for everyone except Parul and Pratyush: an admin switches others on.
  add column if not exists auto_book boolean not null default false;

-- The hosts already on Day.Schedule (seen on the HOS / ZBM 1:1 Session events).
update public.interviewers set dayschedule_user_id = 85611 where dayschedule_user_id is null and name ilike 'pratyush%';
update public.interviewers set dayschedule_user_id = 85658 where dayschedule_user_id is null and name ilike 'parul%';
update public.interviewers set dayschedule_user_id = 85657 where dayschedule_user_id is null and (name ilike 'umer%' or name ilike 'umar%');
-- Only these two get automatic bookings to start with (run once: re-running doesn't switch anyone back on).
do $$
begin
  if not exists (select 1 from public.app_settings where key = 'oneone_auto_book_seeded') then
    update public.interviewers set auto_book = true where name ilike 'pratyush%' or name ilike 'parul%';
    insert into public.app_settings (key, value) values ('oneone_auto_book_seeded', 'true');
  end if;
end $$;

-- Only admins (or the server's sync) may change who gets automatic bookings or their Day.Schedule host.
create or replace function public.interviewers_auto_book_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.auto_book is distinct from old.auto_book or new.dayschedule_user_id is distinct from old.dayschedule_user_id
      or new.profile_id is distinct from old.profile_id)
     and auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can change automatic 1:1 settings for interviewers.';
  end if;
  return new;
end;
$$;
drop trigger if exists interviewers_auto_book_guard on public.interviewers;
create trigger interviewers_auto_book_guard before update on public.interviewers
  for each row execute function public.interviewers_auto_book_guard();
-- New interviewers never start with automatic bookings switched on (unless an admin adds them that way).
create or replace function public.interviewers_auto_book_insert()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.auto_book and auth.uid() is not null and not public.is_admin() then
    new.auto_book := false;
  end if;
  return new;
end;
$$;
drop trigger if exists interviewers_auto_book_insert on public.interviewers;
create trigger interviewers_auto_book_insert before insert on public.interviewers
  for each row execute function public.interviewers_auto_book_insert();

-- The interviewer this login is, for the 1:1 tab (interviewer logins: their linked interviewer).
create or replace function public.my_one_one_interviewer()
returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.my_interviewer_id(),
                  (select i.id from public.interviewers i where i.profile_id = auth.uid() order by i.id limit 1));
$$;
revoke execute on function public.my_one_one_interviewer() from public, anon;
grant  execute on function public.my_one_one_interviewer() to authenticated;

-- 3. Sessions --------------------------------------------------------------------------------------
create table if not exists public.one_one_sessions (
  id                 uuid primary key default gen_random_uuid(),
  candidate_id       uuid not null references public.candidates (id) on delete cascade,
  role               public.candidate_role not null,
  candidate_name     text not null,
  email              text,
  phone              text,
  interviewer_id     bigint references public.interviewers (id) on delete set null,
  dayschedule_booking_id bigint,
  dayschedule_user_id    bigint,
  start_at           timestamptz not null,
  end_at             timestamptz,
  join_url           text,
  source             text not null default 'auto' check (source in ('auto', 'rebook', 'linked')),
  rebook_of          uuid references public.one_one_sessions (id) on delete set null,
  test_percentage    numeric,
  test_submitted_at  text,
  outcome            text check (outcome in ('selected', 'rejected', 'no_show')),
  outcome_by         uuid references public.profiles (id) on delete set null,
  outcome_at         timestamptz,
  canceled           boolean not null default false,
  -- The "your 1:1 is aligned" WhatsApp: waiting (held until morning / not switched on yet), sent,
  -- failed, or skipped (linked to a session someone booked by hand, or no WhatsApp wanted).
  whatsapp_status    text not null default 'waiting' check (whatsapp_status in ('waiting', 'sent', 'failed', 'skipped')),
  whatsapp_error     text,
  whatsapp_sent_at   timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index if not exists one_one_sessions_booking_idx on public.one_one_sessions (dayschedule_booking_id) where dayschedule_booking_id is not null;
create index if not exists one_one_sessions_start_idx       on public.one_one_sessions (start_at);
create index if not exists one_one_sessions_interviewer_idx on public.one_one_sessions (interviewer_id, start_at);
create index if not exists one_one_sessions_candidate_idx   on public.one_one_sessions (candidate_id, start_at desc);
create index if not exists one_one_sessions_whatsapp_idx    on public.one_one_sessions (whatsapp_status) where whatsapp_status = 'waiting';

alter table public.one_one_sessions enable row level security;
drop policy if exists "team reads sessions" on public.one_one_sessions;
create policy "team reads sessions" on public.one_one_sessions for select to authenticated
  using ((select public.is_full_member()) or interviewer_id = (select public.my_one_one_interviewer()));
-- Changes only go through set_one_one_outcome() (logins) or the server's sync (service key).

create table if not exists public.one_one_runs (
  id          bigint generated always as identity primary key,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  trigger     text not null default 'schedule',  -- schedule | button
  summary     jsonb not null default '{}'
);
create index if not exists one_one_runs_started_idx on public.one_one_runs (started_at desc);
alter table public.one_one_runs enable row level security;
drop policy if exists "team reads runs" on public.one_one_runs;
create policy "team reads runs" on public.one_one_runs for select to authenticated using ((select public.is_full_member()));

-- 4. Outcome buttons ---------------------------------------------------------------------------------
--    Selected / Rejected / No-show: saves the outcome on the session and moves the candidate to that
--    stage, keeping the interviewer. The interviewer of the session, or a full team member, may do it.
--    p_outcome null = undo (the candidate goes back to 1:1 Aligned).
create or replace function public.set_one_one_outcome(p_session uuid, p_outcome text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_s       public.one_one_sessions;
  v_key     text;
  v_stage   bigint;
  v_name    text;
begin
  select * into v_s from public.one_one_sessions where id = p_session;
  if not found then
    raise exception 'That session no longer exists. Reload the page.';
  end if;
  if not (public.is_full_member() or (v_s.interviewer_id is not null and v_s.interviewer_id = public.my_one_one_interviewer())) then
    raise exception 'Only the interviewer of this session or a team member can do that.';
  end if;
  if p_outcome is not null and p_outcome not in ('selected', 'rejected', 'no_show') then
    raise exception 'Unknown outcome.';
  end if;

  v_key := case p_outcome when 'selected' then 'oneone_selected_stage_id'
                          when 'rejected' then 'oneone_rejected_stage_id'
                          when 'no_show'  then 'oneone_noshow_stage_id'
                          else 'oneone_aligned_stage_id' end;
  select (value #>> '{}')::bigint into v_stage from public.app_settings where key = v_key;
  select name into v_name from public.stages where id = v_stage;
  if v_name is null then
    raise exception 'The stage for this button is missing. Check Settings → Stages.';
  end if;

  update public.one_one_sessions
  set outcome = p_outcome,
      outcome_by = case when p_outcome is null then null else auth.uid() end,
      outcome_at = case when p_outcome is null then null else now() end,
      updated_at = now()
  where id = p_session;

  -- The candidate keeps the session's interviewer (the stage-change trigger logs who did it).
  update public.candidates
  set stage_id = v_stage,
      interviewer_id = coalesce(v_s.interviewer_id, interviewer_id)
  where id = v_s.candidate_id
    and (stage_id is distinct from v_stage or interviewer_id is distinct from coalesce(v_s.interviewer_id, interviewer_id));

  return jsonb_build_object('stage', v_name, 'stage_id', v_stage);
end;
$$;
revoke execute on function public.set_one_one_outcome(uuid, text) from public, anon;
grant  execute on function public.set_one_one_outcome(uuid, text) to authenticated;

-- 5. Numbers for the 1:1 tab (admins) ------------------------------------------------------------
--    Per interviewer: sessions booked / taken (time passed or marked), selected, rejected, no-shows; LOI Sent and later
--    (candidates whose interviewer is them and whose stage is at or after "LOI Sent").
create or replace function public.one_one_numbers(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_loi_pos  int;
  v_rec_pos  int;
  v_out      jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only admins can see these numbers.';
  end if;
  select position into v_loi_pos from public.stages where name ilike 'LOI Sent%' order by position limit 1;
  select position into v_rec_pos from public.stages where name ilike 'LOI Received%' order by position limit 1;

  with s as (
    select * from public.one_one_sessions
    where not canceled
      and (p_from is null or start_at >= p_from)
      and (p_to is null or start_at < p_to)
  ), per as (
    select i.id, i.name, i.color,
           count(s.id) filter (where s.start_at <= now() or s.outcome is not null)            as held,
           count(s.id)                                                                          as booked,
           count(s.id) filter (where s.outcome = 'selected')                                   as selected,
           count(s.id) filter (where s.outcome = 'rejected')                                   as rejected,
           count(s.id) filter (where s.outcome = 'no_show')                                    as no_show,
           count(s.id) filter (where s.outcome is null and s.start_at <= now())                as no_outcome
    from public.interviewers i
    left join s on s.interviewer_id = i.id
    group by i.id, i.name, i.color
  ), loi as (
    select c.interviewer_id as id,
           count(*) filter (where v_loi_pos is not null and st.position >= v_loi_pos
                                and lower(st.name) not in ('rejected', 'no-show', 'no show')) as loi_sent,
           count(*) filter (where v_rec_pos is not null and st.position >= v_rec_pos
                                and lower(st.name) not in ('rejected', 'no-show', 'no show')) as loi_received
    from public.candidates c
    join public.stages st on st.id = c.stage_id
    where c.interviewer_id is not null
      and exists (select 1 from s where s.candidate_id = c.id)
    group by c.interviewer_id
  ), weeks as (
    select date_trunc('week', (start_at at time zone 'Asia/Kolkata'))::date as week, interviewer_id, count(*) as n
    from s where start_at <= now()
    group by 1, 2
  )
  select jsonb_build_object(
    'interviewers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'color', p.color, 'booked', p.booked, 'held', p.held,
        'selected', p.selected, 'rejected', p.rejected, 'no_show', p.no_show, 'no_outcome', p.no_outcome,
        'loi_sent', coalesce(l.loi_sent, 0), 'loi_received', coalesce(l.loi_received, 0)) order by p.held desc, p.name)
      from per p left join loi l on l.id = p.id
      where p.booked > 0 or coalesce(l.loi_sent, 0) > 0), '[]'),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'interviewer_id', w.interviewer_id, 'n', w.n) order by w.week)
      from weeks w), '[]'),
    'has_loi_received', v_rec_pos is not null
  ) into v_out;
  return v_out;
end;
$$;
revoke execute on function public.one_one_numbers(timestamptz, timestamptz) from public, anon;
grant  execute on function public.one_one_numbers(timestamptz, timestamptz) to authenticated;

-- 6. Settings (the app fills in its defaults; the row marks that this file has run) ----------------
insert into public.app_settings (key, value) values ('oneone', '{}') on conflict (key) do nothing;

-- 7. The server's sync uses these with the service key. (Supabase normally grants them already;
--    listed here so it works on any project.)
grant execute on function public.is_service_call() to authenticated, service_role;
grant execute on function public.is_team_member() to service_role;
grant execute on function public.is_full_member() to service_role;
grant execute on function public.is_admin() to service_role;
grant execute on function public.my_interviewer_id() to service_role;
grant execute on function public.can_see_candidate(bigint) to service_role;
grant execute on function public.find_candidates_by_phone(text[]) to service_role;
grant execute on function public.find_candidates_by_name(public.candidate_role, text[]) to service_role;
grant execute on function public.add_test_candidates(uuid, public.candidate_role, bigint, jsonb) to service_role;
grant execute on function public.move_candidates(uuid[], bigint, bigint) to service_role;
grant execute on function public.save_test_results(jsonb) to service_role;
grant select, insert, update on public.one_one_sessions to service_role;
grant select, insert, update, delete on public.one_one_runs to service_role;
