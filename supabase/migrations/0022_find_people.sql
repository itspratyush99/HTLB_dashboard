-- 0022: finding people properly (release "Sunflower").
--   • Search: every word you type must appear somewhere (any order), small typos are forgiven,
--     a mobile number matches with or without +91 / spaces. "Geetha Gundla" finds "Gundla Geetha".
--   • find_candidates_by_contact(): the test sync finds people by mobile OR email, main or alternate.
--   • find_candidates_by_name_loose(): same name in any order, or one name inside the other
--     ("Amit Kumar" ~ "Amit Kumar Sharma"). Only ever a hint: an admin confirms.
--   • review_items: things the tracker isn't sure about, for an admin to settle (Review tab).
-- Safe to run once on top of 0001–0021. No data changes.

-- 1. Words of a name: lowercase letters only, one-letter initials dropped, sorted, no repeats.
create or replace function public.name_tokens(p text)
returns text[]
language sql immutable parallel safe set search_path = ''
as $$
  select coalesce(array_agg(distinct t order by t), '{}')
  from unnest(regexp_split_to_array(regexp_replace(lower(coalesce(p, '')), '[^a-z]+', ' ', 'g'), ' ')) t
  where length(t) >= 2;
$$;

-- 2. Does the search text contain every word of q? (Any order; a mobile is compared as digits, with or
--    without +91 and spaces; words of 4+ letters may be spelt a little differently: "Geeta" ~ "Geetha".)
create or replace function public.search_match(hay text, q text)
returns boolean
language sql immutable parallel safe set search_path = ''
as $$
  with h as (
    select lower(coalesce(hay, '')) as t,
           regexp_replace(lower(coalesce(hay, '')), '[^a-z0-9@ ]', '', 'g') as t2,
           regexp_replace(coalesce(hay, ''), '\D', '', 'g') as d
  ),
  words as (
    -- A query that is only a number ("+91 98765 43210") is one word.
    select case when trim(coalesce(q, '')) ~ '^[+0-9 ()-]+$' then array[regexp_replace(q, '\D', '', 'g')]
                else regexp_split_to_array(lower(trim(coalesce(q, ''))), '\s+') end as ws
  )
  select coalesce(bool_and(
           case
             when w ~ '^[+0-9-]+$' and length(regexp_replace(w, '\D', '', 'g')) >= 3
               then position(right(regexp_replace(w, '\D', '', 'g'), 10) in h.d) > 0
             else position(w in h.t) > 0
               or (regexp_replace(w, '[^a-z0-9@]', '', 'g') <> '' and position(regexp_replace(w, '[^a-z0-9@]', '', 'g') in h.t2) > 0)
               or (length(w) >= 4 and w ~ '^[a-z]+$' and extensions.word_similarity(w, h.t) >= 0.65)
           end), true)
  from h, words, unnest(words.ws) w
  where w <> '';
$$;

-- 3. Candidate lists: the same function as in 0013, with the new search (one line changed).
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

-- 4. The test sync: people by mobile or email (main or alternate), any role.
create or replace function public.find_candidates_by_contact(p_phones text[], p_emails text[])
returns table (
  id              uuid,
  role            public.candidate_role,
  name            text,
  name_norm       text,
  primary_phone   text,
  alternate_phone text,
  email_norm      text,
  alternate_email text,
  stage_id        bigint,
  stage_name      text,
  stage_position  int,
  tag_name        text,
  source          text
)
language sql stable security invoker set search_path = ''
as $$
  select c.id, c.role, c.name, c.name_norm, c.primary_phone, c.alternate_phone, c.email_norm, c.alternate_email,
         c.stage_id, s.name, s.position, t.name, c.source::text
  from public.candidates c
  join public.stages s on s.id = c.stage_id
  left join public.shortlist_tags t on t.id = c.shortlist_tag_id
  where c.primary_phone = any (coalesce(p_phones, '{}'))
     or right(regexp_replace(coalesce(c.alternate_phone, ''), '\D', '', 'g'), 10) = any (coalesce(p_phones, '{}'))
     or c.email_norm = any (coalesce(p_emails, '{}'))
     or lower(trim(coalesce(c.alternate_email, ''))) = any (coalesce(p_emails, '{}'));
$$;

-- 5. Probably the same person by name: same words in any order, or one name's words all inside the
--    other's (at least two words in common). p_role null = both roles.
create or replace function public.find_candidates_by_name_loose(p_role public.candidate_role, p_names text[])
returns table (query text, id uuid, role public.candidate_role, name text, primary_phone text, email_norm text, stage_name text)
language sql stable security invoker set search_path = ''
as $$
  with q as (select n as query, public.name_tokens(n) as tk from unnest(coalesce(p_names, '{}')) n),
       c as (select c.*, public.name_tokens(c.name) as tk from public.candidates c where p_role is null or c.role = p_role)
  select q.query, c.id, c.role, c.name, c.primary_phone, c.email_norm, s.name
  from q
  join c on (q.tk = c.tk and cardinality(q.tk) >= 1)
         or (cardinality(q.tk) >= 2 and cardinality(c.tk) >= 2 and (q.tk <@ c.tk or c.tk <@ q.tk))
  join public.stages s on s.id = c.stage_id;
$$;

-- 6. Things to settle by hand.
create table if not exists public.review_items (
  id           bigint generated always as identity primary key,
  key          text not null unique,                 -- e.g. "test:HOS:9876543210" (one item per person per test)
  kind         text not null,                        -- other_role | maybe_same | duplicate
  role         public.candidate_role,
  status       text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  decision     text,                                 -- same | new | switch_role | removed | …
  title        text not null,
  details      jsonb not null default '{}'::jsonb,
  candidate_ids uuid[] not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references public.profiles (id) on delete set null
);
create index if not exists review_items_open_idx on public.review_items (status, created_at desc);
alter table public.review_items enable row level security;
drop policy if exists review_items_admin_read on public.review_items;
create policy review_items_admin_read on public.review_items for select to authenticated using (public.is_admin());
-- Written only by the server (service key), after it has checked the person is an admin.

-- 7. Two records with the same mobile or email (any role): for the Review tab.
create or replace function public.duplicate_candidates()
returns table (match_on text, value text, ids uuid[], names text[], roles text[], stages text[], sources text[], created text[])
language sql stable security invoker set search_path = ''
as $$
  with x as (
    select 'mobile' as match_on, c.primary_phone as value, c.* from public.candidates c where c.primary_phone is not null
    union all
    select 'email', c.email_norm, c.* from public.candidates c where c.email_norm is not null
  )
  select x.match_on, x.value, array_agg(x.id order by x.created_at), array_agg(x.name order by x.created_at),
         array_agg(x.role::text order by x.created_at), array_agg(s.name order by x.created_at),
         array_agg(x.source::text order by x.created_at), array_agg(to_char(x.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') order by x.created_at)
  from x join public.stages s on s.id = x.stage_id
  group by x.match_on, x.value
  having count(*) > 1;
$$;

revoke execute on function public.find_candidates_by_contact(text[], text[]) from public, anon;
revoke execute on function public.find_candidates_by_name_loose(public.candidate_role, text[]) from public, anon;
revoke execute on function public.duplicate_candidates() from public, anon;
grant execute on function public.name_tokens(text) to authenticated, service_role;
grant execute on function public.search_match(text, text) to authenticated, service_role;
grant execute on function public.find_candidates_by_contact(text[], text[]) to authenticated, service_role;
grant execute on function public.find_candidates_by_name_loose(public.candidate_role, text[]) to authenticated, service_role;
grant execute on function public.duplicate_candidates() to service_role;
grant select, insert, update, delete on public.review_items to service_role;
