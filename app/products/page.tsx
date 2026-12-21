"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { publicCatalogSupabase } from "@/lib/public-catalog-supabase";
import { isFazerProductVisible } from "@/lib/fazercards-source";
import { CATALOG_PRODUCT_COLUMNS } from "@/lib/catalog-products";
import { restoreScrollPosition } from "@/lib/scroll-restoration";
import ProductCard, { type CatalogProduct } from "@/app/components/ProductCard";
import InfiniteLoader from "@/app/components/InfiniteLoader";

interface Product extends CatalogProduct {
  description?: string;
  created_at?: string;
}

interface Category {
  id: number;
  name: string;
  image_url?: string | null;
  image_override?: boolean | null;
  parent_category?: string | null;
  subcategory?: string | null;
  product_count?: number | null;
}

type DeliveryFilter = "all" | "auto" | "manual";
type SortOption = "newest" | "price_asc" | "price_desc" | "popular" | "sold";

const PAGE_SIZE = 100;

export default function AllProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const initialPrefetchStarted = useRef(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedDelivery, setSelectedDelivery] = useState<DeliveryFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  useEffect(() => {
    if (!loading) return restoreScrollPosition();
    return undefined;
  }, [loading]);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialCatalog() {
      setLoading(true);
      const [{ data: productData }, { data: categoryData }] = await Promise.all([
        supabase
          .from("catalog_products")
          .select(CATALOG_PRODUCT_COLUMNS)
          .order("id", { ascending: false })
          .range(0, PAGE_SIZE - 1),
        publicCatalogSupabase.from("categories").select("id, name, image_url, image_override, parent_category, subcategory, product_count").order("name"),
      ]);

      if (cancelled) return;

      const rows = (productData || []) as unknown as Product[];
      setProducts(rows.filter((product) => isFazerProductVisible(product.source_url, product.voucher_stock, product.provider_stock)));
      setCategories(categoryData || []);
      setNextOffset(rows.length);
      setHasMore(rows.length === PAGE_SIZE);
      setLoading(false);
    }

    loadInitialCatalog();
    return () => { cancelled = true; };
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;

    setLoadingMore(true);
    try {
      const { data } = await supabase
        .from("catalog_products")
        .select(CATALOG_PRODUCT_COLUMNS)
        .order("id", { ascending: false })
        .range(nextOffset, nextOffset + PAGE_SIZE - 1);

      const rows = (data || []) as unknown as Product[];
      const visible = rows.filter((product) => isFazerProductVisible(product.source_url, product.voucher_stock, product.provider_stock));
      setProducts((current) => {
        const ids = new Set(current.map((item) => item.id));
        return [...current, ...visible.filter((item) => !ids.has(item.id))];
      });
      setNextOffset((offset) => offset + rows.length);
      setHasMore(rows.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, nextOffset]);

  useEffect(() => {
    if (loading || initialPrefetchStarted.current || !hasMore || loadingMore || products.length === 0) return;
    initialPrefetchStarted.current = true;
    void loadMore();
  }, [hasMore, loadMore, loading, loadingMore, products.length]);

  const filteredAndSortedProducts = useMemo(() => {
    let result = [...products];
    const cleanQuery = searchQuery.trim().toLowerCase();

    if (cleanQuery) {
      const words = cleanQuery.split(/\s+/).filter(Boolean);
      result = result.filter((product) => {
        const text = `${product.title} ${product.category} ${product.parent_category || ""} ${product.subcategory || ""} ${product.seller_name || ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
    }

    if (selectedCategory !== "all") {
      result = result.filter((product) => (product.parent_category || product.category)?.toLowerCase() === selectedCategory.toLowerCase());
    }

    if (selectedDelivery !== "all") {
      result = result.filter((product) => selectedDelivery === "manual"
        ? product.delivery_type === "manual"
        : product.delivery_type !== "manual");
    }

    result.sort((a, b) => {
      const priceA = a.discount_price && a.discount_price < a.price ? a.discount_price : a.price;
      const priceB = b.discount_price && b.discount_price < b.price ? b.discount_price : b.price;
      if (sortBy === "price_asc") return priceA - priceB;
      if (sortBy === "price_desc") return priceB - priceA;
      if (sortBy === "popular") return (b.views || 0) - (a.views || 0);
      if (sortBy === "sold") return (b.sold_count || 0) - (a.sold_count || 0);
      return b.id - a.id;
    });

    return result;
  }, [products, searchQuery, selectedCategory, selectedDelivery, sortBy]);

  const parentCategories = useMemo(
    () => categories.filter((category) => !category.subcategory),
    [categories],
  );

  return (
    <div className="min-h-screen bg-slate-50 p-4 text-slate-900 selection:bg-sky-500 selection:text-white dark:bg-slate-950 dark:text-white sm:p-6 md:p-10">
      <div className="mx-auto max-w-6xl space-y-7">
        <header className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-3 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
          <Link href="/" className="group flex items-center gap-2.5">
            <Image src="/icon.png" alt="Inskeys" width={36} height={36} className="h-9 w-9 object-contain transition group-hover:scale-105" />
            <span className="text-lg font-black tracking-tight">Inskeys</span>
          </Link>
          <Link href="/" className="rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-sky-400 hover:text-sky-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">← Home</Link>
        </header>

        <section className="relative overflow-hidden rounded-[1.75rem] border border-sky-200/70 bg-gradient-to-br from-sky-600 via-blue-600 to-indigo-700 p-6 text-white shadow-xl shadow-sky-500/10 sm:p-9">
          <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-white/15 blur-3xl" />
          <div className="relative flex items-end justify-between gap-5">
            <div>
              <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.25em] text-sky-100">Verified digital marketplace</span>
              <h1 className="text-2xl font-black tracking-tight sm:text-4xl">Explore all products</h1>
              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-sky-100 sm:text-sm">
                {loading ? "Loading verified digital products…" : "Browse the complete verified digital catalog with automatic loading."}
              </p>
            </div>
            <span className="hidden text-5xl drop-shadow-lg sm:block">🎮</span>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white/80 p-3.5 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/70 sm:p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="relative sm:col-span-6">
              <input
                type="text"
                placeholder="Search by product, keyword, or merchant…"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-8 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
              />
              <span className="absolute left-3.5 top-3 text-xs text-slate-400">🔍</span>
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery("")} className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-700 dark:hover:text-white">✕</button>
              )}
            </div>

            <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 sm:col-span-3">
              <option value="all">All Categories ({parentCategories.length})</option>
              {parentCategories.map((category) => <option key={category.id} value={category.name}>{category.name} ({category.product_count || 0})</option>)}
            </select>

            <select value={sortBy} onChange={(event) => setSortBy(event.target.value as SortOption)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 sm:col-span-3">
              <option value="newest">Sort: Newest first</option>
              <option value="price_asc">Price: Low to high</option>
              <option value="price_desc">Price: High to low</option>
              <option value="popular">Most viewed</option>
              <option value="sold">Best selling</option>
            </select>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pt-1 text-[11px]">
            <span className="mr-1 shrink-0 text-[10px] font-black uppercase tracking-wider text-slate-400">Delivery:</span>
            {([
              ["all", "All types", ""],
              ["auto", "⚡ Auto delivery", ""],
              ["manual", "🕒 Manual delivery", ""],
            ] as const).map(([value, label]) => (
              <button key={value} type="button" onClick={() => setSelectedDelivery(value)} className={`shrink-0 rounded-lg border px-3 py-1.5 font-bold transition ${selectedDelivery === value ? "border-sky-400 bg-sky-500 text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400"}`}>
                {label}
              </button>
            ))}
          </div>
        </section>

        {loading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="h-80 animate-pulse rounded-[1.35rem] bg-slate-200 dark:bg-slate-900" />)}
          </div>
        ) : filteredAndSortedProducts.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-16 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <span className="block text-3xl">🔍</span>
            <p className="mt-3 text-sm font-bold">No products found</p>
            <p className="mt-1 text-xs text-slate-500">Try another keyword or filter. More products will load automatically as you scroll.</p>
          </div>
        ) : (
          <section className="space-y-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-black">Available products</h2>
                <p className="mt-1 text-xs text-slate-500">Scroll down — the next products load automatically.</p>
              </div>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[10px] font-black text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">Automatic loading</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {filteredAndSortedProducts.map((product, index) => <ProductCard key={product.id} product={product} categories={categories} priority={index < 4} />)}
            </div>
          </section>
        )}

        <InfiniteLoader loading={loadingMore} hasMore={hasMore} onLoadMore={loadMore} />
      </div>
    </div>
  );
}
