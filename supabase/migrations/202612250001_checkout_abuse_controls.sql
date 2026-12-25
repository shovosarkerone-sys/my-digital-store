-- Keep public catalog access limited to valid seller records and prevent
-- client-side seller applications from self-approving or minting sales.
begin;

create table if not exists public.checkout_blocks (
  kind text not null check (kind in ('ip', 'email', 'user_id')),
  value text not null,
  reason text not null default 'Security block',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (kind, value)
);

alter table public.checkout_blocks enable row level security;
revoke all on table public.checkout_blocks from anon, authenticated;
grant all on table public.checkout_blocks to service_role;

drop policy if exists "Public catalog read for anonymous users" on public.products;
create policy "Public catalog read for verified catalog products"
on public.products
for select
to anon
using (
  seller_id is null
  or exists (
    select 1
    from public.sellers s
    where s.id = products.seller_id
      and s.verification_status = 'verified'
  )
);

drop policy if exists "Sellers manage own products" on public.products;
create policy "Sellers manage own products"
on public.products
for all
to authenticated
using (
  seller_id = (select auth.uid())
  and exists (
    select 1
    from public.sellers s
    where s.id = (select auth.uid())
      and s.verification_status in ('pending', 'verified')
  )
)
with check (
  seller_id = (select auth.uid())
  and exists (
    select 1
    from public.sellers s
    where s.id = (select auth.uid())
      and s.verification_status in ('pending', 'verified')
  )
);

drop policy if exists "Members can create own seller profile" on public.sellers;
create policy "Members can create pending seller profile"
on public.sellers
for insert
to authenticated
with check (
  id = (select auth.uid())
  and verification_status = 'pending'
  and coalesce(total_sales, 0) = 0
  and coalesce(balance, 0) = 0
  and coalesce(hold_balance, 0) = 0
);

commit;
