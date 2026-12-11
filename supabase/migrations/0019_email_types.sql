-- =============================================================================
-- 0019: email types (Round 1 JD & Assessment alongside the welcome email)
-- Run once in Supabase → SQL Editor, AFTER 0018_test_progress.sql.
-- No candidate data is changed. Supabase may warn about "destructive operations"
-- (a check constraint and a function are replaced): click Run query.
-- =============================================================================

alter table public.candidate_emails drop constraint if exists candidate_emails_kind_check;
alter table public.candidate_emails add constraint candidate_emails_kind_check check (kind in ('welcome', 'assessment', 'offer'));

-- Settings → Email content. The defaults live in the app; the row marks that this migration has run.
insert into public.app_settings (key, value) values ('email_settings', '{}') on conflict (key) do nothing;

-- Only admins may change the email content.
create or replace function public.email_settings_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_admin() and (case when tg_op = 'DELETE' then old.key else new.key end) = 'email_settings' then
    raise exception 'Only admins can change the email content.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists email_settings_guard on public.app_settings;
create trigger email_settings_guard before insert or update or delete on public.app_settings for each row execute function public.email_settings_guard();

-- The Mail page list is about the welcome email only.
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
             where e.candidate_id = c.id and e.kind = 'welcome' and e.mode <> 'test'
             order by e.created_at desc limit 1) as last_email,
           (select max(e.created_at) from public.candidate_emails e
             where e.candidate_id = c.id and e.kind = 'welcome' and e.mode = 'test' and e.status = 'sent') as last_test_at
    from public.candidates c
    join st on c.stage_id = st.id
    left join public.mail_drafts d on d.candidate_id = c.id
  )
  select coalesce(jsonb_agg(to_jsonb(list) order by list.stage_changed_at desc), '[]'::jsonb) from list;
$$;
