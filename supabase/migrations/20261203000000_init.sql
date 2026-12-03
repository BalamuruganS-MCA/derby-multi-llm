-- Derby — zero-cost LLM chat
-- Apply with: supabase db push
--
-- Design notes:
--   * bigint identity primary keys (cheap, ordered, index-friendly)
--   * every foreign key is indexed
--   * messages denormalize user_id so RLS is a single index lookup
--   * quota is an atomic upsert, never a read-then-write race
--   * RLS is enabled and forced on every public table

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

create policy "profiles are self-readable"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles are self-updatable"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- conversations
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New chat',
  mode text not null default 'solo' check (mode in ('solo', 'derby')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);

alter table public.conversations enable row level security;
alter table public.conversations force row level security;

create policy "conversations belong to their owner"
  on public.conversations for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  conversation_id bigint not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  model text,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at, id);
create index if not exists messages_user_idx
  on public.messages (user_id);

alter table public.messages enable row level security;
alter table public.messages force row level security;

create policy "messages are readable by their owner"
  on public.messages for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "messages are insertable by their owner"
  on public.messages for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
    )
  );

create policy "messages are deletable by their owner"
  on public.messages for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- daily quota
-- ---------------------------------------------------------------------------
create table if not exists public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  messages integer not null default 0 check (messages >= 0),
  primary key (user_id, day)
);

alter table public.usage_daily enable row level security;
alter table public.usage_daily force row level security;

create policy "usage is self-readable"
  on public.usage_daily for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Atomic quota consumption. Returns exactly one row.
-- security definer lets the counter be written even though clients have no
-- insert/update policy on usage_daily.
create or replace function public.consume_quota(p_limit integer default 20)
returns table (allowed boolean, used integer, remaining integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_used integer;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if p_limit < 1 then
    raise exception 'p_limit must be positive' using errcode = '22023';
  end if;

  insert into public.usage_daily (user_id, day, messages)
  values (v_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update
    set messages = usage_daily.messages + 1
    where usage_daily.messages < p_limit
  returning usage_daily.messages into v_used;

  if v_used is null then
    select u.messages into v_used
    from public.usage_daily u
    where u.user_id = v_user
      and u.day = (now() at time zone 'utc')::date;

    return query
      select false, coalesce(v_used, 0), greatest(p_limit - coalesce(v_used, 0), 0);
  end if;

  return query
    select true, v_used, greatest(p_limit - v_used, 0);
end;
$$;

revoke all on function public.consume_quota(integer) from public;
grant execute on function public.consume_quota(integer) to authenticated;

-- Refund a message when every provider failed before producing a token.
create or replace function public.refund_quota()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.usage_daily
  set messages = greatest(messages - 1, 0)
  where user_id = auth.uid()
    and day = (now() at time zone 'utc')::date;
$$;

revoke all on function public.refund_quota() from public;
grant execute on function public.refund_quota() to authenticated;

-- Read-only quota peek for the UI (does not consume).
create or replace function public.peek_quota(p_limit integer default 20)
returns table (used integer, remaining integer)
language sql
security invoker
set search_path = public, pg_temp
as $$
  select
    coalesce(u.messages, 0)::integer,
    greatest(p_limit - coalesce(u.messages, 0), 0)::integer
  from (select auth.uid() as user_id) me
  left join public.usage_daily u
    on u.user_id = me.user_id
   and u.day = (now() at time zone 'utc')::date;
$$;

grant execute on function public.peek_quota(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- triggers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.touch_updated_at() from public;

drop trigger if exists conversations_touch_updated_at on public.conversations;
create trigger conversations_touch_updated_at
  before update on public.conversations
  for each row execute function public.touch_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(coalesce(new.email, 'friend'), '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
