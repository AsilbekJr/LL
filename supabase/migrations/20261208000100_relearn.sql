-- =====================================================================
-- Birinchi kun qaytishlari: a new word comes back ~10 minutes after its
-- first success and again in the evening (see src/lib/srs/relearn.ts).
-- These same-day returns never change due_date / ladder_step.
--   relearn_step: null = not in same-day learning; 0 = met; 1 / 2 = waiting
--   relearn_at:   when the word comes back
-- =====================================================================

alter table public.cards
  add column relearn_step smallint check (relearn_step between 0 and 2),
  add column relearn_at   timestamptz;

create index cards_user_relearn_idx on public.cards (user_id, relearn_at)
  where relearn_at is not null;

-- A card reset to 'new' (reset_my_data) starts over without old returns.
create or replace function public.cards_clear_relearn()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'new' then
    new.relearn_step := null;
    new.relearn_at := null;
  end if;
  return new;
end;
$$;

create trigger cards_clear_relearn
  before update of status on public.cards
  for each row execute function public.cards_clear_relearn();

-- ---------------------------------------------------------------------
-- Push for the evening return. The regular reminders only count cards due
-- by date, so a day whose only task is the evening return sent nothing.
-- One push per user per day, when the first evening return (step 2) comes.
-- The Edge Function `send-reminders` calls this after claim_due_reminders.
-- ---------------------------------------------------------------------

create table public.relearn_reminder_log (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,
  sent_at  timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.relearn_reminder_log enable row level security;
-- no policies: only the service role (Edge Function) touches it

create or replace function public.claim_relearn_reminders(
  p_now timestamptz default now(),
  p_window_minutes int default 30
)
returns table (user_id uuid, word_count int, subscriptions jsonb)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select c.user_id,
           (p_now at time zone s.timezone)::date as day,
           count(distinct c.item_id)::int as n
    from public.cards c
    join public.settings s on s.user_id = c.user_id
    where c.relearn_step = 2
      and c.relearn_at <= p_now
      and c.relearn_at > p_now - make_interval(mins => p_window_minutes)
      and c.status in ('learning', 'review', 'mastered')
      and c.due_date > (p_now at time zone s.timezone)::date
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = c.user_id)
    group by c.user_id, s.timezone
  ),
  claimed as (
    insert into public.relearn_reminder_log as l (user_id, day)
    select d.user_id, d.day from due d
    on conflict do nothing
    returning l.user_id, l.day
  )
  select cl.user_id,
         d.n,
         (select jsonb_agg(jsonb_build_object('id', ps.id, 'endpoint', ps.endpoint, 'keys', ps.keys))
            from public.push_subscriptions ps where ps.user_id = cl.user_id)
  from claimed cl
  join due d on d.user_id = cl.user_id and d.day = cl.day;
end;
$$;

revoke execute on function public.claim_relearn_reminders(timestamptz, int) from public, anon, authenticated;
grant execute on function public.claim_relearn_reminders(timestamptz, int) to service_role;

create or replace function public.prune_push_reminder_log()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_reminder_log where day < current_date - 14;
  delete from public.relearn_reminder_log where day < current_date - 14;
$$;
revoke execute on function public.prune_push_reminder_log() from public, anon, authenticated;
