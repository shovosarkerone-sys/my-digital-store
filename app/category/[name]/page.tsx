"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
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
}

interface CategoryImageEntry {
  id: number;
  name: string;
  image_url?: string | null;
  image_override?: boolean | null;
  parent_category?: string | null;
  subcategory?: string | null;
}

const PAGE_SIZE = 100;

export default function CategoryProductsPage() {
  const params = useParams();
  const categoryName = decodeURIComponent((params?.name as string) || "");
  const [subcategoryName, setSubcategoryName] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("subcategory") || "";
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryImageEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [sortOption, setSortOption] = useState("latest");
  const loadedCatalogKey = useRef("");
  const initialPrefetchKey = useRef("");
  const catalogKey = `${categoryName}::${subcategoryName}`;

  useEffect(() => {
    if (!loading) return restoreScrollPosition();
    return undefined;
  }, [catalogKey, loading]);

  useEffect(() => {
    supabase
      .from("categories")
      .select("id, name, image_url, image_override, parent_category, subcategory")
      .then(({ data }) => setCategories(data || []));
  }, []);

  useEffect(() => {
    setSubcategoryName(new URLSearchParams(window.location.search).get("subcategory") || "");
  }, [categoryName]);

  useEffect(() => {
    let cancelled = false;
    async function loadCategoryProducts() {
      if (!categoryName) return;
      const requestKey = `${categoryName}::${subcategoryName}`;
      setLoading(true);
      let query = publicCatalogSupabase.from("catalog_products").select(CATALOG_PRODUCT_COLUMNS).eq("parent_category", categoryName);
      if (subcategoryName) query = query.eq("subcategory", subcategoryName);
      const { data } = await query.order("id", { ascending: false }).range(0, PAGE_SIZE - 1);

      if (cancelled) return;
      const rows = (data || []) as unknown as Product[];
      setProducts(rows.filter((product) => isFazerProductVisible(product.source_url, product.voucher_stock, product.provider_stock)));
      setNextOffset(rows.length);
      setHasMore(rows.length === PAGE_SIZE);
      loadedCatalogKey.current = requestKey;
      setLoading(false);
    }
    loadCategoryProducts();
    return () => { cancelled = true; };
  }, [categoryName, subcategoryName]);

  const loadMore = useCallback(async () => {
    if (!categoryName || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      let query = publicCatalogSupabase.from("catalog_products").select(CATALOG_PRODUCT_COLUMNS).eq("parent_category", categoryName);
      if (subcategoryName) query = query.eq("subcategory", subcategoryName);
      const { data } = await query.order("id", { ascending: false }).range(nextOffset, nextOffset + PAGE_SIZE - 1);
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
  }, [categoryName, subcategoryName, hasMore, loadingMore, nextOffset]);

  useEffect(() => {
    if (
      loading ||
      loadedCatalogKey.current !== catalogKey ||
      initialPrefetchKey.current === catalogKey ||
      !hasMore ||
      loadingMore ||
      products.length === 0
    ) return;
    initialPrefetchKey.current = catalogKey;
    void loadMore();
  }, [catalogKey, hasMore, loadMore, loading, loadingMore, products.length]);

  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => {
      const priceA = a.discount_price && a.discount_price < a.price ? a.discount_price : a.price;
      const priceB = b.discount_price && b.discount_price < b.price ? b.discount_price : b.price;
      if (sortOption === "name-asc") return a.title.localeCompare(b.title);
      if (sortOption === "name-desc") return b.title.localeCompare(a.title);
      if (sortOption === "price-asc") return priceA - priceB;
      if (sortOption === "price-desc") return priceB - priceA;
      return b.id - a.id;
    });
  }, [products, sortOption]);

  return (
    <div className="min-h-screen bg-slate-50 p-4 text-slate-900 transition-colors duration-200 dark:bg-slate-950 dark:text-white sm:p-6 md:p-10">
      <div className="mx-auto max-w-6xl space-y-7">
        <header className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-3 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
          <Link href="/" className="flex items-center gap-2.5"><Image src="/icon.png" alt="Inskeys" width={36} height={36} className="h-9 w-9 object-contain" /><span className="text-lg font-black tracking-tight">Inskeys</span></Link>
          <Link href="/" className="rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-sky-400 hover:text-sky-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">← Home</Link>
        </header>

        <section className="relative overflow-hidden rounded-[1.75rem] border border-sky-200/70 bg-gradient-to-br from-sky-600 via-blue-600 to-indigo-700 p-6 text-white shadow-xl shadow-sky-500/10 sm:p-9">
          <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-white/15 blur-3xl" />
          <div className="relative flex items-end justify-between gap-5"><div><span className="mb-2 block text-[10px] font-black uppercase tracking-[0.25em] text-sky-100">Category collection</span><h1 className="max-w-3xl text-2xl font-black tracking-tight sm:text-4xl">{subcategoryName ? `${categoryName} / ${subcategoryName}` : categoryName || "Browse Products"}</h1><p className="mt-2 text-xs leading-relaxed text-sky-100 sm:text-sm">{loading ? "Loading verified digital products…" : "Automatic loading is enabled — scroll down to browse."}</p></div><span className="hidden text-5xl drop-shadow-lg sm:block">🎮</span></div>
        </section>

        {loading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="h-72 animate-pulse rounded-2xl bg-slate-200 sm:h-80 sm:rounded-[1.35rem] dark:bg-slate-900" />)}</div>
        ) : products.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-16 text-center text-sm text-slate-500 shadow-sm dark:border-slate-800 dark:bg-slate-900">No products found under “{subcategoryName ? `${categoryName} / ${subcategoryName}` : categoryName}”.</div>
        ) : (
          <section className="space-y-5">
            <div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black">Explore products</h2><p className="mt-1 text-xs text-slate-500">Automatic loading is enabled.</p></div><select value={sortOption} onChange={(event) => setSortOption(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 outline-none focus:border-sky-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"><option value="latest">Latest Added</option><option value="price-asc">Price: Low to High</option><option value="price-desc">Price: High to Low</option><option value="name-asc">Name: A to Z</option><option value="name-desc">Name: Z to A</option></select></div>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{sortedProducts.map((product, index) => <ProductCard key={product.id} product={product} categories={categories} priority={index < 4} />)}</div>
            <InfiniteLoader loading={loadingMore} hasMore={hasMore} onLoadMore={loadMore} />
          </section>
        )}
      </div>
    </div>
  );
}
