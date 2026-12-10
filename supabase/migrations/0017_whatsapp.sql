-- =====================================================================================
-- HTLB Candidate Tracker: WhatsApp through AI Sensy (release "Lotus")
--
--   • whatsapp_messages: one row per template message sent from the tracker (or a failed attempt).
--     Status moves forward only: sent → delivered → read → replied (or failed).
--   • whatsapp_events: every AI Sensy webhook notification, raw, stored once per notification id.
--   • whatsapp_webhook(): called by the webhook route with the service key; applies one notification.
--   • Sends and replies show in the Activity Log and the candidate's history.
-- Safe to run more than once.
-- =====================================================================================

alter type public.activity_action add value if not exists 'whatsapp_sent';
alter type public.activity_action add value if not exists 'whatsapp_reply';

-- 1. Messages ------------------------------------------------------------------------------------
create table if not exists public.whatsapp_messages (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid references public.candidates (id) on delete cascade,
  candidate_name  text not null,
  role            public.candidate_role,
  destination     text not null check (destination ~ '^91[6-9][0-9]{9}$'),
  phone10         text generated always as (right(destination, 10)) stored,
  campaign        text not null,            -- the AI Sensy API campaign name
  campaign_label  text,                     -- e.g. "72h reminder"
  template_params jsonb not null default '[]',
  from_tag        text,                     -- the Shortlisted tag at the time of sending ("No tag", "72h"…)
  batch_id        uuid,                     -- all messages of one send
  status          text not null check (status in ('sent', 'failed', 'delivered', 'read', 'replied')),
  error           text,
  reply_text      text,                     -- the latest reply
  replies         int not null default 0,
  sent_by         uuid references public.profiles (id) default auth.uid(),
  created_at      timestamptz not null default now(),
  delivered_at    timestamptz,
  read_at         timestamptz,
  failed_at       timestamptz,
  replied_at      timestamptz,              -- first reply
  last_reply_at   timestamptz,
  updated_at      timestamptz not null default now()
);
create index if not exists whatsapp_messages_phone_idx     on public.whatsapp_messages (phone10, created_at desc);
create index if not exists whatsapp_messages_candidate_idx on public.whatsapp_messages (candidate_id, created_at desc);
create index if not exists whatsapp_messages_created_idx   on public.whatsapp_messages (created_at desc);
create index if not exists whatsapp_messages_batch_idx     on public.whatsapp_messages (batch_id);

-- "Who sent it" comes from the login; a new row is only ever "sent" or "failed".
create or replace function public.whatsapp_messages_stamp()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.sent_by := auth.uid();
    if new.status not in ('sent', 'failed') then
      raise exception 'A new WhatsApp message can only be sent or failed.';
    end if;
    new.delivered_at := null; new.read_at := null; new.replied_at := null; new.last_reply_at := null;
    new.reply_text := null; new.replies := 0;
    new.failed_at := case when new.status = 'failed' then now() end;
  end if;
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists whatsapp_messages_stamp on public.whatsapp_messages;
create trigger whatsapp_messages_stamp before insert on public.whatsapp_messages for each row execute function public.whatsapp_messages_stamp();

-- Sends show in the Activity Log and the candidate's history (one group per send).
create or replace function public.whatsapp_messages_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'sent' then
    insert into public.activity_log (user_id, action, role, candidate_id, bulk_action_id, details)
    values (new.sent_by, 'whatsapp_sent', new.role, new.candidate_id, new.batch_id,
            jsonb_build_object('candidate_name', new.candidate_name, 'campaign', new.campaign,
                               'label', new.campaign_label, 'to', new.destination, 'from_tag', new.from_tag));
  end if;
  return new;
end;
$$;
drop trigger if exists whatsapp_messages_log on public.whatsapp_messages;
create trigger whatsapp_messages_log after insert on public.whatsapp_messages for each row execute function public.whatsapp_messages_log();

alter table public.whatsapp_messages enable row level security;
drop policy if exists "team reads whatsapp"  on public.whatsapp_messages;
drop policy if exists "team sends whatsapp"  on public.whatsapp_messages;
create policy "team reads whatsapp" on public.whatsapp_messages for select to authenticated using ((select public.is_full_member()));
create policy "team sends whatsapp" on public.whatsapp_messages for insert to authenticated with check ((select public.is_full_member()));
revoke update, delete on public.whatsapp_messages from authenticated;

-- 2. Webhook notifications (raw) ---------------------------------------------------------------
create table if not exists public.whatsapp_events (
  id              bigint generated always as identity primary key,
  notification_id text unique,
  topic           text,
  phone10         text,
  message_id      uuid references public.whatsapp_messages (id) on delete set null,
  outcome         text,
  payload         jsonb not null,
  received_at     timestamptz not null default now()
);
create index if not exists whatsapp_events_received_idx on public.whatsapp_events (received_at desc);

alter table public.whatsapp_events enable row level security;
drop policy if exists "admins read whatsapp events" on public.whatsapp_events;
create policy "admins read whatsapp events" on public.whatsapp_events for select to authenticated using ((select public.is_admin()));
revoke insert, update, delete on public.whatsapp_events from authenticated;

-- 3. Apply one notification ---------------------------------------------------------------------
-- p_kind: 'status' | 'reply' | 'ignore'. Status events need the campaign name (so an agent's own chat
-- message never changes a campaign's status); replies go to the latest message sent to that number.
create or replace function public.whatsapp_webhook(
  p_notification_id text,
  p_topic           text,
  p_kind            text,
  p_status          text,
  p_phone           text,
  p_campaign        text,
  p_text            text,
  p_error           text,
  p_at              timestamptz,
  p_payload         jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_event bigint;
  v_msg   public.whatsapp_messages;
  v_at    timestamptz := coalesce(p_at, now());
  v_rank  constant jsonb := '{"failed": 0, "sent": 1, "delivered": 2, "read": 3, "replied": 4}';
  v_out   text;
begin
  insert into public.whatsapp_events (notification_id, topic, phone10, payload, outcome)
  values (nullif(p_notification_id, ''), p_topic, p_phone, coalesce(p_payload, '{}'), 'received')
  on conflict (notification_id) do nothing
  returning id into v_event;
  if v_event is null then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  if p_kind not in ('status', 'reply') or p_phone is null or (p_kind = 'status' and (p_status is null or p_campaign is null)) then
    v_out := 'ignored';
  else
    select * into v_msg
    from public.whatsapp_messages m
    where m.phone10 = p_phone
      and m.created_at > now() - interval '45 days'
      and (p_kind = 'reply' or m.campaign = p_campaign)
    order by m.created_at desc
    limit 1
    for update;

    if v_msg.id is null then
      v_out := 'no matching message';
    elsif p_kind = 'reply' then
      update public.whatsapp_messages
      set status        = 'replied',
          reply_text    = coalesce(p_text, reply_text),
          replies       = replies + 1,
          replied_at    = coalesce(replied_at, v_at),
          last_reply_at = greatest(coalesce(last_reply_at, v_at), v_at),
          read_at       = coalesce(read_at, v_at),
          delivered_at  = coalesce(delivered_at, v_at),
          error         = null,
          updated_at    = now()
      where id = v_msg.id;
      insert into public.activity_log (user_id, action, role, candidate_id, details)
      values (null, 'whatsapp_reply', v_msg.role, v_msg.candidate_id,
              jsonb_build_object('candidate_name', v_msg.candidate_name, 'campaign', v_msg.campaign,
                                 'label', v_msg.campaign_label, 'text', left(coalesce(p_text, ''), 300)));
      v_out := 'reply saved';
    elsif p_status = 'failed' then
      if v_msg.status = 'sent' then
        update public.whatsapp_messages
        set status = 'failed', error = coalesce(p_error, 'Failed'), failed_at = v_at, updated_at = now()
        where id = v_msg.id;
        v_out := 'failed';
      else
        v_out := 'failure after delivery ignored';
      end if;
    elsif p_status in ('sent', 'delivered', 'read') then
      -- Times always fill in (read implies delivered); the status itself only moves forward.
      update public.whatsapp_messages
      set delivered_at = case when p_status in ('delivered', 'read') then coalesce(delivered_at, v_at) else delivered_at end,
          read_at      = case when p_status = 'read' then coalesce(read_at, v_at) else read_at end,
          status       = case when p_status <> 'sent' and (v_rank ->> p_status)::int > (v_rank ->> status)::int then p_status else status end,
          error        = case when p_status <> 'sent' and (v_rank ->> p_status)::int > (v_rank ->> status)::int then null else error end,
          updated_at   = now()
      where id = v_msg.id;
      v_out := p_status;
    else
      v_out := 'ignored';
    end if;
  end if;

  update public.whatsapp_events set message_id = v_msg.id, outcome = v_out where id = v_event;
  return jsonb_build_object('outcome', v_out, 'message_id', v_msg.id);
end;
$$;
revoke execute on function public.whatsapp_webhook(text, text, text, text, text, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
grant  execute on function public.whatsapp_webhook(text, text, text, text, text, text, text, text, timestamptz, jsonb) to service_role;

-- Old raw notifications are not needed forever (keeps the table small). Called by the webhook now and then.
create or replace function public.whatsapp_events_prune()
returns void
language sql security definer set search_path = ''
as $$
  delete from public.whatsapp_events where received_at < now() - interval '60 days';
$$;
revoke execute on function public.whatsapp_events_prune() from public, anon, authenticated;
grant  execute on function public.whatsapp_events_prune() to service_role;
