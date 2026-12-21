import { publicCatalogSupabase } from "@/lib/public-catalog-supabase";
import { isFazerProductVisible } from "@/lib/fazercards-source";
import { CATALOG_PRODUCT_COLUMNS } from "@/lib/catalog-products";
import StoreFront from "./components/StoreFront";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 100;

export default async function HomePage() {
  // ডাটাবেজ থেকে ক্যাটাগরি ও প্রোডাক্ট ফেচ করা
  const [{ data: products }, { data: categories }] = await Promise.all([
    publicCatalogSupabase.from("catalog_products").select(CATALOG_PRODUCT_COLUMNS).order("id", { ascending: false }).range(0, PAGE_SIZE - 1),
    publicCatalogSupabase
      .from("categories")
      .select("id, name, image_url, image_override, parent_category, subcategory, product_count")
      .order("name", { ascending: true }),
  ]);

  const rawProducts = (products || []) as unknown as Array<{
    id: number;
    title: string;
    category: string;
    parent_category?: string | null;
    subcategory?: string | null;
    price: number;
    discount_price?: number | null;
    discount_until?: string | null;
    delivery_type?: "auto" | "manual";
    description?: string;
    image_url: string | null;
    views?: number;
    seller_id?: string | null;
    seller_name?: string | null;
    voucher_stock?: number | null;
    source_url?: string | null;
    sold_count?: number;
    provider_stock?: number | null;
    provider_stock_updated_at?: string | null;
  }>;
  const categoryRows = categories || [];
  const totalCatalogCount = categoryRows
    .filter((category) => !category.subcategory)
    .reduce((total, category) => total + Number(category.product_count || 0), 0);

  return (
    <StoreFront
      initialProducts={rawProducts.filter((product) => isFazerProductVisible(product.source_url, product.voucher_stock, product.provider_stock))}
      categories={categoryRows}
      initialOffset={rawProducts.length}
      initialHasMore={rawProducts.length === PAGE_SIZE}
      totalCatalogCount={totalCatalogCount || rawProducts.length}
    />
  );
}
