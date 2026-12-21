// Keep catalog cards lightweight. Full product details are fetched only on the
// product page; infinite scrolling never downloads large descriptions or extra
// fields that the grid cannot use.
export const CATALOG_PRODUCT_COLUMNS = [
  "id",
  "title",
  "category",
  "parent_category",
  "subcategory",
  "price",
  "discount_price",
  "discount_until",
  "delivery_type",
  "description",
  "image_url",
  "views",
  "seller_id",
  "seller_name",
  "voucher_stock",
  "sold_count",
  "source_url",
  "provider_stock",
  "provider_stock_updated_at",
].join(", ");
