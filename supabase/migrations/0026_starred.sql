-- =====================================================================================
-- HTLB Candidate Tracker: Starred candidates (release "Wisteria")
--
--   • candidates.starred (+ starred_at, starred_by): top people for sales, one list for the team.
--   • set_starred(ids, on): star / unstar, for anyone who may change those candidates (team members;
--     interviewer logins for their own candidates, through the same row rules as every change).
--   • filtered_candidates(): learns the "starred" filter (Starred tab, and the filter panel).
-- Run once in Supabase → SQL Editor, AFTER 0025_zoom.sql. Safe to run more than once.
-- Nothing is starred by running it.
-- =====================================================================================

alter table public.candidates
  add column if not exists starred    boolean not null default false,
  add column if not exists starred_at timestamptz,
  add column if not exists starred_by uuid references public.profiles (id) on delete set null;

create index if not exists candidates_starred_idx on public.candidates (role, starred_at desc) where starred;

create or replace function public.set_starred(p_ids uuid[], p_value boolean)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_changed int;
begin
  if not public.is_full_member() and public.my_interviewer_id() is null then
    raise exception 'Your login cannot change candidates';
  end if;
  with changed as (
    update public.candidates c
    set starred    = coalesce(p_value, false),
        starred_at = case when coalesce(p_value, false) then now() end,
        starred_by = case when coalesce(p_value, false) then auth.uid() end
    where c.id = any (coalesce(p_ids, '{}'))
      and c.starred is distinct from coalesce(p_value, false)
    returning 1
  )
  select count(*) into v_changed from changed;
  return jsonb_build_object('changed', v_changed, 'unchanged', cardinality(coalesce(p_ids, '{}')) - v_changed);
end;
$$;
revoke execute on function public.set_starred(uuid[], boolean) from public, anon;
grant execute on function public.set_starred(uuid[], boolean) to authenticated;

-- Same as 0022, plus the Starred filter.
create or replace function public.filtered_candidates(p_role public.candidate_role, f jsonb)
returns setof public.candidates
language sql stable security invoker set search_path = ''
as $$
  select c.*
  from public.candidates c
  where (p_role is null or c.role = p_role)  -- null = All (ZBM + HOS)
    -- global search
    and (coalesce(f->>'q', '') = '' or public.search_match(c.search_text, f->>'q'))
    -- stage / interviewer
    and (cardinality(public.jsonb_text_array(f->'stage_ids')) = 0
         or c.stage_id::text = any (public.jsonb_text_array(f->'stage_ids')))
    and (cardinality(public.jsonb_text_array(f->'interviewer_ids')) = 0
         or c.interviewer_id::text = any (public.jsonb_text_array(f->'interviewer_ids'))
         or (c.interviewer_id is null and 'none' = any (public.jsonb_text_array(f->'interviewer_ids'))))
    -- dates
    and (f->>'created_from' is null or c.created_at >= public.ist_day_start(f->>'created_from'))
    and (f->>'created_to'   is null or c.created_at <  public.ist_day_start(f->>'created_to') + interval '1 day')
    and (f->>'applied_from' is null or c.applied_on >= (f->>'applied_from')::date)
    and (f->>'applied_to'   is null or c.applied_on <= (f->>'applied_to')::date)
    and (f->>'stage_changed_from' is null or c.stage_changed_at >= public.ist_day_start(f->>'stage_changed_from'))
    and (f->>'stage_changed_to'   is null or c.stage_changed_at <  public.ist_day_start(f->>'stage_changed_to') + interval '1 day')
    -- locations
    and (cardinality(public.jsonb_text_array(f->'current_locations')) = 0
         or lower(c.current_location) = any (select lower(x) from unnest(public.jsonb_text_array(f->'current_locations')) x))
    and (cardinality(public.jsonb_text_array(f->'home_towns')) = 0
         or lower(c.home_town) = any (select lower(x) from unnest(public.jsonb_text_array(f->'home_towns')) x))
    and (coalesce(f->>'preferred_location', '') = '' or c.preferred_locations ilike '%' || trim(f->>'preferred_location') || '%')
    -- experience (years) and salary (lakhs)
    and (f->>'exp_min'    is null or c.total_exp_months >= (f->>'exp_min')::numeric * 12)
    and (f->>'exp_max'    is null or c.total_exp_months <= (f->>'exp_max')::numeric * 12)
    and (f->>'salary_min' is null or c.salary_lakhs >= (f->>'salary_min')::numeric)
    and (f->>'salary_max' is null or c.salary_lakhs <= (f->>'salary_max')::numeric)
    -- pick-lists
    and (cardinality(public.jsonb_text_array(f->'notice_periods')) = 0 or c.notice_period = any (public.jsonb_text_array(f->'notice_periods')))
    and (cardinality(public.jsonb_text_array(f->'genders'))        = 0 or c.gender        = any (public.jsonb_text_array(f->'genders')))
    and (cardinality(public.jsonb_text_array(f->'ug_degrees'))     = 0 or c.ug_degree     = any (public.jsonb_text_array(f->'ug_degrees')))
    and (cardinality(public.jsonb_text_array(f->'pg_degrees'))     = 0 or c.pg_degree     = any (public.jsonb_text_array(f->'pg_degrees')))
    -- contains
    and (coalesce(f->>'company', '')     = '' or c.current_company ilike '%' || trim(f->>'company') || '%')
    and (coalesce(f->>'designation', '') = '' or c.designation     ilike '%' || trim(f->>'designation') || '%')
    -- mobile usable for the bulk sender?
    and (coalesce(f->>'phone_status', '') = ''
         or (f->>'phone_status' = 'valid'   and c.primary_phone is not null)
         or (f->>'phone_status' = 'invalid' and c.primary_phone is null))
    and (f->>'upload_id' is null or c.upload_id = (f->>'upload_id')::uuid)
    -- Shortlisted tags (72h / 48h / 24h / Hold, or "none" = no tag). Tags only exist in the starting stage,
    -- so a tag filter always means "in Shortlisted with this tag".
    and (cardinality(public.jsonb_text_array(f->'tag_ids')) = 0
         or (c.stage_id = (select s0.id from public.stages s0 where s0.is_default limit 1)
             and (c.shortlist_tag_id::text = any (public.jsonb_text_array(f->'tag_ids'))
                  or (c.shortlist_tag_id is null and 'none' = any (public.jsonb_text_array(f->'tag_ids'))))))
    -- Starred ("yes" = only starred, "no" = only not starred)
    and (coalesce(f->>'starred', '') = ''
         or (f->>'starred' = 'yes' and c.starred)
         or (f->>'starred' = 'no'  and not c.starred))
    -- Rescheduled 1:1s ("yes" = only rescheduled, "no" = only not rescheduled)
    and (coalesce(f->>'rescheduled', '') = ''
         or (f->>'rescheduled' = 'yes' and c.rescheduled)
         or (f->>'rescheduled' = 'no'  and not c.rescheduled))
    -- screening answers: every condition given must hold
    and not exists (
      select 1
      from jsonb_each(case when jsonb_typeof(f->'screening') = 'object' then f->'screening' else '{}'::jsonb end) s(question, cond)
      where not coalesce(
        (cond->>'min'  is null or (c.screening->s.question->>'n')::numeric >= (cond->>'min')::numeric)
        and (cond->>'max'  is null or (c.screening->s.question->>'n')::numeric <= (cond->>'max')::numeric)
        and (coalesce(cond->>'text', '') = '' or c.screening->s.question->>'t' ilike '%' || trim(cond->>'text') || '%'),
        false)
    );
$$;
