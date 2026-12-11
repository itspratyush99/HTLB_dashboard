-- =====================================================================================
-- HTLB Candidate Tracker: test progress (release "Orchid")
--
--   • Two new stages right after Shortlisted:  Test Not Started → Test In Progress
--     (then JD and Assessment Test Cleared, as before).
--   • Each candidate keeps their latest test result: status, score, questions answered.
--   • save_test_results(): writes those from a test-file upload.
--   • The test upload remembers which test it was (ZBM / HOS), for the Test tab.
-- Safe to run more than once. No candidate moves stage by running it.
-- =====================================================================================

-- 1. Stages ----------------------------------------------------------------------------
do $$
declare
  v_short_pos int;
begin
  if not exists (select 1 from public.stages where name = 'Test Not Started') then
    select position into v_short_pos from public.stages where is_default order by position limit 1;
    v_short_pos := coalesce(v_short_pos, 1);
    -- Make room: everything after Shortlisted moves two places down.
    update public.stages set position = position + 2 where position > v_short_pos;
    insert into public.stages (name, position, color, is_default, requires_interviewer) values
      ('Test Not Started', v_short_pos + 1, '#94a3b8', false, false),
      ('Test In Progress', v_short_pos + 2, '#0ea5e9', false, false);
  end if;
end $$;

insert into public.app_settings (key, value)
select 'test_not_started_stage_id', to_jsonb(id) from public.stages where name = 'Test Not Started'
on conflict (key) do nothing;
insert into public.app_settings (key, value)
select 'test_in_progress_stage_id', to_jsonb(id) from public.stages where name = 'Test In Progress'
on conflict (key) do nothing;

-- 1b. Which test a test-results upload was (ZBM or HOS): the Test tab shows the latest of each.
alter table public.uploads add column if not exists test_role public.candidate_role;
create index if not exists uploads_test_role_idx on public.uploads (kind, test_role, uploaded_at desc);

-- 2. Latest test result on each candidate ---------------------------------------------------
alter table public.candidates
  add column if not exists test_status       text check (test_status in ('submitted', 'in_progress', 'not_started')),
  add column if not exists test_percentage   numeric,
  add column if not exists test_attempted    int,
  add column if not exists test_submitted_at text,          -- as written in the file ("11 Dec 2026, 12:22 pm IST")
  add column if not exists test_updated_at   timestamptz;

create index if not exists candidates_test_status_idx on public.candidates (role, test_status);

-- p_rows: [{ "id": uuid, "status": "submitted"|"in_progress"|"not_started", "percentage": n|null,
--            "attempted": n|null, "submitted_at": text|null }]
create or replace function public.save_test_results(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  if not public.is_full_member() then
    raise exception 'Only full team members can upload test results.';
  end if;
  update public.candidates c
  set test_status       = r.status,
      test_percentage   = r.percentage,
      test_attempted    = r.attempted,
      test_submitted_at = r.submitted_at,
      test_updated_at   = now()
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb))
       as r(id uuid, status text, percentage numeric, attempted int, submitted_at text)
  where c.id = r.id
    and r.status in ('submitted', 'in_progress', 'not_started');
  get diagnostics v_count = row_count;
  return jsonb_build_object('saved', v_count);
end;
$$;
revoke execute on function public.save_test_results(jsonb) from public, anon;
grant  execute on function public.save_test_results(jsonb) to authenticated;
