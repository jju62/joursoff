create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  keys jsonb not null,
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_https_endpoint check (endpoint like 'https://%'),
  constraint push_subscriptions_valid_keys check (
    jsonb_typeof(keys) = 'object'
    and jsonb_typeof(keys -> 'p256dh') = 'string'
    and jsonb_typeof(keys -> 'auth') = 'string'
  )
);

alter table public.push_subscriptions enable row level security;

revoke all on table public.push_subscriptions from public, anon;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.set_push_subscription_owner()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.user_id := auth.uid();
  return new;
end;
$$;

drop trigger if exists set_push_subscription_owner on public.push_subscriptions;
create trigger set_push_subscription_owner
  before insert or update on public.push_subscriptions
  for each row execute function public.set_push_subscription_owner();

revoke all on function public.set_push_subscription_owner() from public, anon;
grant execute on function public.set_push_subscription_owner() to authenticated;
