-- Materialize public stock counts so public views never need voucher_codes.
begin;

alter table public.products
  add column if not exists voucher_stock integer not null default 0;

update public.products p
set voucher_stock = coalesce(
  (
    select count(*)::integer
    from regexp_split_to_table(coalesce(p.voucher_codes, ''), E'\\r?\\n+') as code
    where btrim(code) <> ''
  ),
  0
);

create or replace function public.sync_product_voucher_stock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.voucher_stock := coalesce(
    (
      select count(*)::integer
      from regexp_split_to_table(coalesce(new.voucher_codes, ''), E'\\r?\\n+') as code
      where btrim(code) <> ''
    ),
    0
  );
  return new;
end;
$$;

drop trigger if exists products_voucher_stock_sync on public.products;
create trigger products_voucher_stock_sync
before insert or update of voucher_codes on public.products
for each row
execute function public.sync_product_voucher_stock();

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
  p.voucher_stock
from public.products p;

grant select on public.catalog_products to anon, authenticated;

commit;