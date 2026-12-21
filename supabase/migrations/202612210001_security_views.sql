-- Public-safe read models for the catalog and seller pages.
create or replace view public.catalog_products as
select
  p.id,
  p.title,
  p.category,
  p.parent_category,
  p.subcategory,
  p.price,
  p.discount_price,
  p.discount_until,
  p.delivery_type,
  p.description,
  p.image_url,
  p.views,
  p.seller_id,
  p.seller_name,
  p.sold_count,
  p.source_url,
  p.provider_stock,
  p.provider_stock_updated_at,
  coalesce(
    (
      select count(*)::integer
      from regexp_split_to_table(coalesce(p.voucher_codes, ''), E'\\r?\\n+') as code
      where btrim(code) <> ''
    ),
    0
  ) as voucher_stock
from public.products p;

create or replace view public.public_sellers as
select
  s.id,
  s.shop_name,
  s.country,
  s.description,
  s.seller_level,
  s.total_sales,
  s.created_at
from public.sellers s
where s.verification_status = 'verified';

grant select on public.catalog_products to anon, authenticated;
grant select on public.public_sellers to anon, authenticated;