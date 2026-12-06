-- Premium passes bought through BML Connect. Only the game server (service_role) writes these tables.

create table if not exists public.premium_memberships (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  premium_until timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.premium_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  bml_transaction_id text unique,
  amount integer not null check (amount > 0),
  currency text not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create index if not exists premium_payments_user_created_idx
  on public.premium_payments (user_id, created_at desc);

alter table public.premium_memberships enable row level security;
alter table public.premium_payments enable row level security;

revoke all on public.premium_memberships from anon, authenticated;
revoke all on public.premium_payments from anon, authenticated;
grant select on public.premium_memberships to authenticated;
grant select on public.premium_payments to authenticated;

create policy premium_memberships_select_own on public.premium_memberships
  for select to authenticated using (user_id = (select auth.uid()));

create policy premium_payments_select_own on public.premium_payments
  for select to authenticated using (user_id = (select auth.uid()));

-- Marks one pending payment confirmed and extends the pass in the same transaction, so a payment
-- confirmed twice (redirect and webhook racing) only ever grants one pass.
create or replace function public.confirm_premium_payment(p_bml_transaction_id text, p_days integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_until timestamptz;
begin
  update public.premium_payments
     set status = 'confirmed', confirmed_at = now()
   where bml_transaction_id = p_bml_transaction_id and status = 'pending'
  returning user_id into v_user_id;

  if v_user_id is null then
    return null;
  end if;

  insert into public.premium_memberships as m (user_id, premium_until)
  values (v_user_id, now() + make_interval(days => p_days))
  on conflict (user_id) do update
    set premium_until = greatest(m.premium_until, now()) + make_interval(days => p_days),
        updated_at = now()
  returning premium_until into v_until;

  return v_until;
end;
$$;

revoke all on function public.confirm_premium_payment(text, integer) from public, anon, authenticated;
grant execute on function public.confirm_premium_payment(text, integer) to service_role;
