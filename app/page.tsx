import { supabase } from "@/lib/supabase";
import { isFazerProductVisible } from "@/lib/fazercards-source";
import StoreFront from "./components/StoreFront";

export const revalidate = 60; // পেজ ক্যাশ থাকবে, ফলে কোনো লোডিং ল্যাগ বা সার্ভার হ্যাং হবে না
const PAGE_SIZE = 30;

export default async function HomePage() {
  // ডাটাবেজ থেকে ক্যাটাগরি ও প্রোডাক্ট ফেচ করা
  const [{ data: products }, { data: categories }] = await Promise.all([
    supabase.from("products").select("*").order("id", { ascending: false }).range(0, PAGE_SIZE - 1),
    supabase.from("categories").select("*").order("name", { ascending: true }),
  ]);

  const rawProducts = products || [];

  return (
    <StoreFront
      initialProducts={rawProducts.filter((product) => isFazerProductVisible(product.source_url, product.voucher_codes))}
      categories={categories || []}
      initialOffset={rawProducts.length}
      initialHasMore={rawProducts.length === PAGE_SIZE}
    />
  );
}
