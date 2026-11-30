-- =============================================================================
-- 0015: Mail section (welcome email + Letter of Intent)
-- Run once in Supabase → SQL Editor, AFTER 0014_add_candidate_manually.sql.
--
--   1. "Can send email" per team member (admins switch it on; admins can always send)
--   2. A "Selected" stage (just before LOI Sent) whose candidates appear on the Mail page
--   3. mail_drafts: the details typed in for a candidate, kept until the email is sent
--   4. candidate_emails: every email sent (or that failed), shown on the Mail page and in history
--   5. mail_candidates(): the list for the Mail page
-- No candidate data is changed. Supabase may show the "destructive operations" warning
-- (a helper function is replaced): click Run query.
-- =============================================================================

alter type public.activity_action add value if not exists 'email_sent';

-- 1. Permission ------------------------------------------------------------------
alter table public.profiles add column if not exists can_send_email boolean not null default false;

create or replace function public.can_send_email()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active and (is_admin or can_send_email));
$$;
revoke execute on function public.can_send_email() from public, anon;
grant  execute on function public.can_send_email() to authenticated;

-- Same guard as 0007, plus: only admins can give or take away "can send email".
create or replace function public.profiles_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  if not public.is_admin() and auth.uid() is not null then
    new.is_admin := old.is_admin;
    new.is_active := old.is_active;
    new.access := old.access;
    new.interviewer_id := old.interviewer_id;
    new.can_send_email := old.can_send_email;
  end if;
  if new.is_admin then
    new.access := 'full';
  end if;
  if new.access = 'full' then
    new.interviewer_id := null;
  end if;
  if new.access = 'interviewer' and new.interviewer_id is null then
    raise exception 'Choose which interviewer this login belongs to.';
  end if;
  if auth.uid() = old.id and old.is_admin and (not new.is_admin or not new.is_active) then
    raise exception 'You can''t remove your own admin access. Ask another admin.';
  end if;
  if (old.is_admin and old.is_active) and not (new.is_admin and new.is_active)
     and not exists (select 1 from public.profiles where is_admin and is_active and id <> old.id) then
    raise exception 'There must always be at least one active admin.';
  end if;
  return new;
end;
$$;

-- 2. "Selected" stage + which stage feeds the Mail page ------------------------------
do $$
declare
  v_id  bigint;
  v_pos int;
begin
  select id into v_id from public.stages where lower(trim(name)) = 'selected';
  if v_id is null then
    select position into v_pos from public.stages where lower(trim(name)) = 'loi sent';
    if v_pos is null then
      select coalesce(max(position), 0) + 1 into v_pos from public.stages;
    else
      update public.stages set position = position + 1 where position >= v_pos;
    end if;
    insert into public.stages (name, position, color) values ('Selected', v_pos, '#0f766e') returning id into v_id;
  end if;
  insert into public.app_settings (key, value) values ('mail_stage_id', to_jsonb(v_id)) on conflict (key) do nothing;
end $$;

-- 3. Drafts -----------------------------------------------------------------------------
create table if not exists public.mail_drafts (
  candidate_id uuid primary key references public.candidates (id) on delete cascade,
  details      jsonb not null default '{}',
  updated_by   uuid references public.profiles (id) default auth.uid(),
  updated_at   timestamptz not null default now()
);

create or replace function public.mail_drafts_stamp()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists mail_drafts_stamp on public.mail_drafts;
create trigger mail_drafts_stamp before insert or update on public.mail_drafts for each row execute function public.mail_drafts_stamp();

alter table public.mail_drafts enable row level security;
drop policy if exists "senders read drafts" on public.mail_drafts;
drop policy if exists "senders add drafts" on public.mail_drafts;
drop policy if exists "senders change drafts" on public.mail_drafts;
create policy "senders read drafts"   on public.mail_drafts for select to authenticated using ((select public.can_send_email()));
create policy "senders add drafts"    on public.mail_drafts for insert to authenticated with check ((select public.can_send_email()));
create policy "senders change drafts" on public.mail_drafts for update to authenticated using ((select public.can_send_email())) with check ((select public.can_send_email()));

-- 4. Sent emails (append-only) ------------------------------------------------------------
-- Deleting a candidate (admin delete) removes their email rows too; the Activity Log keeps the count.
create table if not exists public.candidate_emails (
  id             uuid primary key default gen_random_uuid(),
  candidate_id   uuid references public.candidates (id) on delete cascade,
  candidate_name text not null,
  role           public.candidate_role,
  kind           text not null default 'welcome' check (kind in ('welcome')),
  mode           text not null check (mode in ('test', 'real', 'resend')),
  to_address     text not null,
  cc             text,
  subject        text not null,
  details        jsonb not null default '{}',  -- the values used (email + LOI), for the record
  loi_attached   boolean not null default false,
  status         text not null check (status in ('sent', 'failed')),
  message_id     text,
  error          text,
  sent_by        uuid references public.profiles (id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create index if not exists candidate_emails_candidate_idx on public.candidate_emails (candidate_id, created_at desc);

-- "Who sent it" comes from the login, never from the browser.
create or replace function public.candidate_emails_stamp()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null then new.sent_by := auth.uid(); end if;
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists candidate_emails_stamp on public.candidate_emails;
create trigger candidate_emails_stamp before insert on public.candidate_emails for each row execute function public.candidate_emails_stamp();

-- Real sends show in the Activity Log and the candidate's history.
create or replace function public.candidate_emails_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'sent' and new.mode <> 'test' then
    insert into public.activity_log (user_id, action, role, candidate_id, details)
    values (new.sent_by, 'email_sent', new.role, new.candidate_id,
            jsonb_build_object('candidate_name', new.candidate_name, 'kind', new.kind, 'mode', new.mode,
                               'to', new.to_address, 'subject', new.subject, 'loi_attached', new.loi_attached));
  end if;
  return new;
end;
$$;
drop trigger if exists candidate_emails_log on public.candidate_emails;
create trigger candidate_emails_log after insert on public.candidate_emails for each row execute function public.candidate_emails_log();

alter table public.candidate_emails enable row level security;
drop policy if exists "team reads emails" on public.candidate_emails;
drop policy if exists "senders add emails" on public.candidate_emails;
create policy "team reads emails"  on public.candidate_emails for select to authenticated
  using ((select public.is_full_member()) or (select public.can_send_email()));
create policy "senders add emails" on public.candidate_emails for insert to authenticated with check ((select public.can_send_email()));
revoke update, delete on public.candidate_emails from authenticated;

-- 5. Mail page list ----------------------------------------------------------------------------
-- Everyone in the Mail stage, with their saved draft and their latest email (tests counted separately).
create or replace function public.mail_candidates()
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with st as (
    select (value #>> '{}')::bigint as id from public.app_settings where key = 'mail_stage_id'
  ), list as (
    select c.id, c.role, c.name, c.email, c.primary_phone, c.current_location, c.stage_changed_at,
           d.details as draft, d.updated_at as draft_updated_at,
           (select jsonb_build_object('status', e.status, 'mode', e.mode, 'at', e.created_at, 'error', e.error,
                                      'to', e.to_address, 'by', p.full_name, 'loi_attached', e.loi_attached)
              from public.candidate_emails e left join public.profiles p on p.id = e.sent_by
             where e.candidate_id = c.id and e.mode <> 'test'
             order by e.created_at desc limit 1) as last_email,
           (select max(e.created_at) from public.candidate_emails e
             where e.candidate_id = c.id and e.mode = 'test' and e.status = 'sent') as last_test_at
    from public.candidates c
    join st on c.stage_id = st.id
    left join public.mail_drafts d on d.candidate_id = c.id
  )
  select coalesce(jsonb_agg(to_jsonb(list) order by list.stage_changed_at desc), '[]'::jsonb) from list;
$$;
revoke execute on function public.mail_candidates() from public, anon;
grant  execute on function public.mail_candidates() to authenticated;
