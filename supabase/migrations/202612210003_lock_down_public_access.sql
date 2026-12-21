-- Close direct table access and keep public reads behind safe views.
begin;

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.sellers enable row level security;
alter table public.orders enable row level security;
alter table public.banned_users enable row level security;
alter table public.direct_messages enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
alter table public.provider_sync_state enable row level security;

drop policy if exists "Public full access on categories" on public.categories;
drop policy if exists "Public full access on products" on public.products;
drop policy if exists "Allow insert/delete for admin" on public.banned_users;
drop policy if exists "Allow public read for banned users" on public.banned_users;
drop policy if exists "Public can view completed orders with link" on public.orders;
drop policy if exists "Allow authenticated and buyers to insert messages" on public.direct_messages;
drop policy if exists "Allow users to read their own messages" on public.direct_messages;
drop policy if exists "Allow insert for support messages" on public.support_messages;
drop policy if exists "Allow select for support messages" on public.support_messages;
drop policy if exists "Allow update for support tickets" on public.support_tickets;
drop policy if exists "Users can insert their own tickets" on public.support_tickets;
drop policy if exists "Users can view their own tickets" on public.support_tickets;

drop policy if exists "Public can read categories" on public.categories;
create policy "Public can read categories"
on public.categories
for select
to anon, authenticated
using (true);

drop policy if exists "Sellers manage own products" on public.products;
create policy "Sellers manage own products"
on public.products
for all
to authenticated
using (seller_id = auth.uid())
with check (seller_id = auth.uid());

drop policy if exists "Members can read own seller profile" on public.sellers;
create policy "Members can read own seller profile"
on public.sellers
for select
to authenticated
using (id = auth.uid());

drop policy if exists "Members can create own seller profile" on public.sellers;
create policy "Members can create own seller profile"
on public.sellers
for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "Members can update own Telegram setting" on public.sellers;
create policy "Members can update own Telegram setting"
on public.sellers
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "Members can read their own orders" on public.orders;
create policy "Members can read their own orders"
on public.orders
for select
to authenticated
using (
  lower(user_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

drop policy if exists "Members can read own ban status" on public.banned_users;
create policy "Members can read own ban status"
on public.banned_users
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Members can read their messages" on public.direct_messages;
create policy "Members can read their messages"
on public.direct_messages
for select
to authenticated
using (
  lower(sender_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or lower(receiver_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

drop policy if exists "Members can send their own messages" on public.direct_messages;
create policy "Members can send their own messages"
on public.direct_messages
for insert
to authenticated
with check (
  lower(sender_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

drop policy if exists "Members can read own support tickets" on public.support_tickets;
create policy "Members can read own support tickets"
on public.support_tickets
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Members can create own support tickets" on public.support_tickets;
create policy "Members can create own support tickets"
on public.support_tickets
for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "Members can update own support tickets" on public.support_tickets;
create policy "Members can update own support tickets"
on public.support_tickets
for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "Members can read own support messages" on public.support_messages;
create policy "Members can read own support messages"
on public.support_messages
for select
to authenticated
using (
  exists (
    select 1
    from public.support_tickets t
    where t.id = support_messages.ticket_id
      and t.user_id = auth.uid()
  )
);

drop policy if exists "Members can send own support messages" on public.support_messages;
create policy "Members can send own support messages"
on public.support_messages
for insert
to authenticated
with check (
  sender_id = auth.uid()
  and exists (
    select 1
    from public.support_tickets t
    where t.id = support_messages.ticket_id
      and t.user_id = auth.uid()
  )
);

-- Remove the previous broad object grants. Service-role access is retained.
revoke all on table public.categories, public.products, public.sellers,
  public.orders, public.banned_users, public.direct_messages,
  public.support_tickets, public.support_messages, public.provider_sync_state
  from anon, authenticated;

grant select on table public.categories to anon, authenticated;
grant select, insert, update, delete on table public.products to authenticated;
grant select, insert, update on table public.sellers to authenticated;
grant update (telegram_chat_id) on table public.sellers to authenticated;
grant select on table public.orders to authenticated;
grant select, insert on table public.direct_messages to authenticated;
grant select, insert, update on table public.support_tickets to authenticated;
grant select, insert on table public.support_messages to authenticated;
grant select on table public.banned_users to authenticated;

revoke execute on function public.update_fazercards_provider_stock(jsonb) from public, anon, authenticated;
grant execute on function public.update_fazercards_provider_stock(jsonb) to service_role;

create or replace function public.increment_views(row_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.products
  set views = coalesce(views, 0) + 1
  where id = row_id;
end;
$$;

revoke execute on function public.increment_views(bigint) from public;
grant execute on function public.increment_views(bigint) to anon, authenticated;

commit;