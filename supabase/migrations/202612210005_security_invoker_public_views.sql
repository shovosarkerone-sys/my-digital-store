-- Make public projection views execute as the querying role.
begin;

drop policy if exists "Public catalog read for anonymous users" on public.products;
create policy "Public catalog read for anonymous users"
on public.products
for select
to anon
using (true);

drop policy if exists "Public verified seller read for anonymous users" on public.sellers;
create policy "Public verified seller read for anonymous users"
on public.sellers
for select
to anon
using (verification_status = 'verified');

revoke select on table public.products from anon;
grant select (
  id, title, category, parent_category, subcategory, price,
  discount_price, discount_until, delivery_type, description,
  image_url, views, seller_id, seller_name, sold_count, source_url,
  provider_stock, provider_stock_updated_at, voucher_stock
) on table public.products to anon;

revoke select on table public.sellers from anon;
grant select (
  id, shop_name, country, description, seller_level,
  total_sales, created_at, verification_status
) on table public.sellers to anon;

alter view public.catalog_products set (security_invoker = true);
alter view public.public_sellers set (security_invoker = true);

commit;