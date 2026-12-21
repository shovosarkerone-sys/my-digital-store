"use client";
import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import { publicCatalogSupabase } from "@/lib/public-catalog-supabase";
import { isFazerProductVisible } from "@/lib/fazercards-source";
import { getCatalogImageUrl } from "@/lib/fazercards-image";
import { getEffectiveCatalogImageUrl } from "@/lib/catalog-image";
import { CATALOG_PRODUCT_COLUMNS } from "@/lib/catalog-products";
import { rememberScrollPosition, restoreScrollPosition } from "@/lib/scroll-restoration";
import { useTheme } from "next-themes";
import ProductCard, { type CatalogProduct } from "./ProductCard";
import InfiniteLoader from "./InfiniteLoader";

interface Product extends CatalogProduct {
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
  voucher_stock?: string | null;
  source_url?: string | null;
  sold_count?: number;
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

export default function StoreFront({
  initialProducts,
  categories,
  initialOffset = initialProducts.length,
  initialHasMore = false,
  totalCatalogCount = initialProducts.length,
}: {
  initialProducts: Product[];
  categories: Category[];
  initialOffset?: number;
  initialHasMore?: boolean;
  totalCatalogCount?: number;
}) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isSeller, setIsSeller] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortOption, setSortOption] = useState<string>("latest");
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [isCategoriesMenuOpen, setIsCategoriesMenuOpen] = useState<boolean>(false);
  const [isThemeDropdownOpen, setIsThemeDropdownOpen] = useState<boolean>(false);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [nextOffset, setNextOffset] = useState(initialOffset);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const pageSize = 100;
  const initialPrefetchStarted = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => restoreScrollPosition(), []);

  useEffect(() => {
    async function checkUserStatus() {
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUser(user);
      if (user) {
        const { data: bannedData } = await supabase.from("banned_users").select("user_id").eq("user_id", user.id).maybeSingle();
        if (bannedData) {
          router.push("/dashboard");
          return;
        }
        const { data: sellerData } = await supabase.from("sellers").select("id").eq("id", user.id).maybeSingle();
        setIsSeller(!!sellerData);
      }
    }
    checkUserStatus();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (_, session) => {
      const user = session?.user || null;
      setCurrentUser(user);
      if (user) {
        const { data: bannedData } = await supabase.from("banned_users").select("user_id").eq("user_id", user.id).maybeSingle();
        if (bannedData) {
          router.push("/dashboard");
          return;
        }
        const { data: sellerData } = await supabase.from("sellers").select("id").eq("id", user.id).maybeSingle();
        setIsSeller(!!sellerData);
      } else {
        setIsSeller(false);
      }
    });
    return () => {
      authListener?.subscription.unsubscribe();
    };
  }, [router]);

  const filteredProducts = useMemo(() => {
    let result = [...products];
    const cleanQuery = searchQuery.trim().toLowerCase();
    if (cleanQuery) {
      const searchWords = cleanQuery.split(/\s+/).filter(Boolean);
      result = result.filter((product) => {
        const targetText = `${product.title} ${product.category} ${product.parent_category || ""} ${product.subcategory || ""}`.toLowerCase();
        return searchWords.every((word) => targetText.includes(word));
      });
    }
    result.sort((a, b) => {
      const priceA = a.discount_price && a.discount_price < a.price && (!a.discount_until || new Date(a.discount_until) > new Date()) ? a.discount_price : a.price;
      const priceB = b.discount_price && b.discount_price < b.price && (!b.discount_until || new Date(b.discount_until) > new Date()) ? b.discount_price : b.price;
      switch (sortOption) {
        case "name-asc": return a.title.localeCompare(b.title);
        case "name-desc": return b.title.localeCompare(a.title);
        case "price-asc": return priceA - priceB;
        case "price-desc": return priceB - priceA;
        case "latest": default: return b.id - a.id;
      }
    });
    return result;
  }, [products, searchQuery, sortOption]);

  const instantSuggestions = useMemo(() => {
    const cleanQuery = searchQuery.trim().toLowerCase();
    if (!cleanQuery) return [];
    const searchWords = cleanQuery.split(/\s+/).filter(Boolean);
    return products.filter((product) => {
      const targetText = `${product.title} ${product.category} ${product.parent_category || ""} ${product.subcategory || ""}`.toLowerCase();
      return searchWords.every((word) => targetText.includes(word));
    }).slice(0, 6);
  }, [products, searchQuery]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const { data, error } = await supabase
        .from("catalog_products")
        .select(CATALOG_PRODUCT_COLUMNS)
        .order("id", { ascending: false })
        .range(nextOffset, nextOffset + pageSize - 1);
      const rows = (data || []) as unknown as Product[];
      if (!error) {
        const visible = rows.filter((product) => isFazerProductVisible(product.source_url, product.voucher_stock, product.provider_stock));
        setProducts((current) => {
          const ids = new Set(current.map((item) => item.id));
          return [...current, ...visible.filter((item) => !ids.has(item.id))];
        });
        setNextOffset((offset) => offset + rows.length);
        setHasMore(rows.length === pageSize);
      }
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, nextOffset]);

  // Warm the next chunk immediately after the first catalog chunk is visible.
  // This removes the first-scroll wait without requesting the whole catalog at
  // once or creating any new storage objects.
  useEffect(() => {
    if (initialPrefetchStarted.current || !hasMore || loadingMore) return;
    initialPrefetchStarted.current = true;
    void loadMore();
  }, [hasMore, loadingMore, loadMore]);
  const parentCategories = useMemo(() => categories.filter((category) => !category.subcategory), [categories]);
  const visibleCategories = parentCategories;
  const subcategoriesFor = useCallback((parent: string) => {
    const featured = ["PUBG Mobile", "Amazon", "Apple", "Google Play", "Steam", "PlayStation", "Xbox", "Roblox"];
    const rank = (name?: string | null) => {
      const index = featured.indexOf(name || "");
      return index === -1 ? featured.length : index;
    };
    return categories
      .filter((category) => category.parent_category === parent && Boolean(category.subcategory))
      .sort((a, b) => rank(a.subcategory) - rank(b.subcategory) || Number(b.product_count || 0) - Number(a.product_count || 0) || (a.subcategory || "").localeCompare(b.subcategory || ""));
  }, [categories]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = searchQuery.trim();
    if (clean) {
      setIsSearchFocused(false);
      router.push(`/search?q=${encodeURIComponent(clean)}`);
    }
  };

  const currentThemeLabel = !mounted ? "System" : theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System";
  const currentThemeIcon = !mounted ? "💻" : theme === "light" ? "☀️" : theme === "dark" ? "🌙" : "💻";

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white selection:bg-sky-500 selection:text-white transition-colors duration-200">
      <header className="sticky top-0 z-40 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 md:px-8 py-3 flex items-center justify-between transition-colors duration-200">
        <div className="flex items-center gap-3">
          <button onClick={() => setIsMenuOpen(!isMenuOpen)} className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500/50 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer" aria-label="Toggle Menu">
            {isMenuOpen ? <span className="text-base font-bold text-sky-500 dark:text-sky-400 leading-none">✕</span> : <><span className="w-5 h-0.5 bg-slate-700 dark:bg-slate-200 rounded-full"></span><span className="w-5 h-0.5 bg-slate-700 dark:bg-slate-200 rounded-full"></span><span className="w-5 h-0.5 bg-slate-700 dark:bg-slate-200 rounded-full"></span></>}
          </button>
          <Link href="/" className="flex items-center gap-2.5 group">
            <Image src="/icon.png" alt="Inskeys" width={38} height={38} className="w-9 h-9 sm:w-10 sm:h-10 object-contain shrink-0 transition-transform group-hover:scale-105 bg-transparent" />
            <span className="font-black text-2xl tracking-tight text-slate-900 dark:text-white leading-none">Inskeys</span>
          </Link>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {isSeller && <Link href="/dashboard" className="text-xs font-bold bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 px-3.5 py-2 rounded-xl transition cursor-pointer">Seller Dashboard</Link>}
          {currentUser ? (
            <Link href="/dashboard" className="text-xs font-bold bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white px-3 py-2 rounded-xl transition flex items-center gap-2 cursor-pointer">
              <div className="w-5 h-5 rounded-full bg-sky-500 text-white flex items-center justify-center text-[10px] font-black">{currentUser.user_metadata?.full_name?.charAt(0)?.toUpperCase() || "U"}</div>
              <span className="max-w-[80px] truncate hidden sm:inline">{currentUser.user_metadata?.full_name?.split(" ")[0] || "Account"}</span>
            </Link>
          ) : (
            <Link href="/auth" className="text-xs font-bold bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 hover:border-sky-500/50 text-slate-900 dark:text-white px-3.5 py-2 rounded-xl transition cursor-pointer shadow-sm">Log In</Link>
          )}
        </div>
      </header>

      {isMenuOpen && <div onClick={() => setIsMenuOpen(false)} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 transition-opacity" />}
      
      <aside className={`fixed top-0 left-0 bottom-0 z-50 w-72 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 p-5 shadow-2xl flex flex-col transition-transform duration-300 ease-in-out ${isMenuOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Image src="/icon.png" alt="Inskeys" width={40} height={40} className="w-10 h-10 object-contain shrink-0 bg-transparent" />
            <span className="font-black text-2xl tracking-tight text-slate-900 dark:text-white leading-none">Inskeys</span>
          </div>
          <button onClick={() => setIsMenuOpen(false)} className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center text-sm font-bold transition cursor-pointer">✕</button>
        </div>
        <nav className="space-y-4 flex-1 overflow-y-auto pr-1 flex flex-col">
          <div>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-2 px-2">Browse Menu</span>
            <div className="space-y-2">
              {isSeller ? (
                <Link href="/dashboard" onClick={() => setIsMenuOpen(false)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-sky-500 text-white shadow-lg shadow-sky-500/20 transition cursor-pointer"><span>Seller Dashboard</span><span>→</span></Link>
              ) : (
                <Link href="/become-seller" onClick={() => setIsMenuOpen(false)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-sky-500 text-white shadow-lg shadow-sky-500/20 transition cursor-pointer"><span>Become a Seller</span><span>→</span></Link>
              )}
              <Link href="/products" onClick={() => setIsMenuOpen(false)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-sky-500 text-white shadow-lg shadow-sky-500/20 transition cursor-pointer"><span>All Products</span><span className="text-[11px] bg-sky-600/80 px-2 py-0.5 rounded-full font-mono">{totalCatalogCount}</span></Link>
              <Link href="/order" onClick={() => setIsMenuOpen(false)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-white shadow-lg shadow-emerald-500/20 transition cursor-pointer"><span>My Orders / Track Order</span><span>→</span></Link>
              <button type="button" onClick={() => setIsCategoriesMenuOpen(!isCategoriesMenuOpen)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-200 transition cursor-pointer"><span>Categories</span><span className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 font-mono"><span className="bg-slate-200 dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-800">{parentCategories.length}</span><span>{isCategoriesMenuOpen ? "▲" : "▼"}</span></span></button>
              {isCategoriesMenuOpen && (
                <div className="mt-2 max-h-[70vh] space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800/80 dark:bg-slate-950/60">
                  {parentCategories.map((cat) => (
                    <div key={cat.id} className="rounded-xl border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900/80">
                      <Link href={`/category/${encodeURIComponent(cat.name)}`} onClick={() => setIsMenuOpen(false)} className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-xs font-black text-slate-800 transition hover:bg-sky-500/10 hover:text-sky-600 dark:text-slate-200 dark:hover:text-sky-400"><span className="truncate">{cat.name}</span><span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{cat.product_count || 0}</span></Link>
                      <div className="mt-1 space-y-0.5 border-t border-slate-100 pt-1 pl-2 dark:border-slate-800">
                        {subcategoriesFor(cat.name).slice(0, 8).map((subcategory) => <Link key={subcategory.id} href={`/category/${encodeURIComponent(cat.name)}?subcategory=${encodeURIComponent(subcategory.subcategory || "")}`} onClick={() => setIsMenuOpen(false)} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-sky-500/10 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400"><span className="truncate">{subcategory.subcategory}</span><span className="shrink-0 font-mono text-[10px] text-slate-400">{subcategory.product_count || 0}</span></Link>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Link href="/about" onClick={() => setIsMenuOpen(false)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"><span>About Inskeys</span><span>📖</span></Link>
            </div>
          </div>
          <div className="mt-auto pt-4 space-y-3 border-t border-slate-200 dark:border-slate-800">
            {!currentUser && <Link href="/auth" onClick={() => setIsMenuOpen(false)} className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white transition cursor-pointer border border-slate-300 dark:border-slate-700">Log In / Register</Link>}
            <div className="relative">
              <button type="button" onClick={() => setIsThemeDropdownOpen(!isThemeDropdownOpen)} className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-200 transition cursor-pointer"><div className="flex items-center gap-2"><span className="text-sm">{currentThemeIcon}</span><span>Theme: {currentThemeLabel}</span></div><span className="text-[10px] text-slate-500 dark:text-slate-400">{isThemeDropdownOpen ? "▲" : "▼"}</span></button>
              {isThemeDropdownOpen && (
                <div className="mt-2 space-y-1 bg-slate-50 dark:bg-slate-950/80 rounded-xl p-2 border border-slate-200 dark:border-slate-800">
                  <button onClick={() => { setTheme("light"); setIsThemeDropdownOpen(false); }} className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer ${theme === "light" ? "bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 font-bold" : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"}`}><span>☀️</span> Light</button>
                  <button onClick={() => { setTheme("dark"); setIsThemeDropdownOpen(false); }} className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer ${theme === "dark" ? "bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 font-bold" : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"}`}><span>🌙</span> Dark</button>
                  <button onClick={() => { setTheme("system"); setIsThemeDropdownOpen(false); }} className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition cursor-pointer ${theme === "system" ? "bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 font-bold" : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"}`}><span>💻</span> System Default</button>
                </div>
              )}
            </div>
          </div>
        </nav>
      </aside>

      <main className="p-4 sm:p-6 md:p-10 max-w-7xl mx-auto w-full space-y-10">
        <section className="relative isolate overflow-hidden rounded-[2rem] border border-sky-400/20 bg-slate-950 shadow-2xl shadow-sky-950/20">
          <img src="/inskeys-hero.webp" alt="Digital products marketplace" className="absolute inset-0 h-full w-full object-cover object-center" />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/90 to-slate-950/35" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/20" />
          <div className="relative z-10 flex min-h-[330px] flex-col items-center justify-center space-y-4 px-5 py-8 text-center sm:min-h-[390px] sm:px-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-300/30 bg-sky-400/10 px-3.5 py-1 text-xs font-semibold text-sky-100">🛡️ 36-Hour Buyer Protection Guarantee</div>
          <div className="max-w-2xl space-y-2"><h1 className="text-3xl font-black leading-tight tracking-tight md:text-5xl"><span className="text-white">Premium Digital </span><span className="bg-gradient-to-r from-sky-300 via-cyan-200 to-blue-400 bg-clip-text text-transparent">Marketplace</span></h1><p className="mx-auto max-w-xl text-xs leading-relaxed text-slate-200 md:text-sm">Explore game keys, digital vouchers, and activation licenses with verified crypto checkout.</p></div>
          <div className="relative w-full max-w-2xl text-left mt-2">
            <form onSubmit={handleSearchSubmit} className="relative flex items-center">
              <input type="text" placeholder="Search products by title, category, game..." value={searchQuery} onFocus={() => setIsSearchFocused(true)} onBlur={() => setTimeout(() => setIsSearchFocused(false), 250)} onChange={(e) => setSearchQuery(e.target.value)} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:border-sky-500 rounded-2xl py-3.5 pl-12 pr-32 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 transition duration-200 shadow-sm dark:shadow-xl" />
              <span className="absolute left-4 text-slate-400 dark:text-slate-500 text-base">🔍</span>
              {searchQuery && <button type="button" onClick={() => setSearchQuery("")} className="absolute right-24 text-xs text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 cursor-pointer">✕</button>}
              <button type="submit" className="absolute right-2 top-2 bottom-2 px-4 bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md transition active:scale-95 cursor-pointer"><span>Search</span></button>
            </form>
            {isSearchFocused && searchQuery.trim().length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-40 divide-y divide-slate-100 dark:divide-slate-800/70">
                {instantSuggestions.length > 0 ? (
                  <>
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-semibold px-4"><span>Matching Suggestions ({instantSuggestions.length})</span><span className="text-sky-500 dark:text-sky-400 text-[10px]">Instant View</span></div>
                    {instantSuggestions.map((item) => {
                      const hasDiscount = Boolean(item.discount_price && item.discount_price < item.price && (!item.discount_until || new Date(item.discount_until) > new Date()));
                      const suggestionImage = getCatalogImageUrl(getEffectiveCatalogImageUrl(item, categories));
                      return (
                        <Link key={item.id} href={`/product/${item.id}`} onClick={rememberScrollPosition} className="flex items-center gap-3 p-3 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition group">
                          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center relative">{suggestionImage ? <img src={suggestionImage} alt={item.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-105 transition duration-200" /> : <span className="text-xs text-slate-400 dark:text-slate-600">🎮</span>}</div>
                          <div className="flex-1 min-w-0"><h4 className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-sky-500 dark:group-hover:text-sky-400 transition truncate">{item.title}</h4><div className="flex items-center gap-2 mt-0.5"><span className="text-[10px] text-slate-500 dark:text-slate-400">{item.category}</span>{item.delivery_type === "manual" && <span className="text-[9px] px-1.5 py-0.2 bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20 rounded font-semibold">🕒 Manual</span>}</div></div>
                          <div className="text-right shrink-0">{hasDiscount ? <div className="flex flex-col items-end"><span className="text-[10px] line-through text-slate-400 dark:text-slate-500">${item.price}</span><span className="text-xs font-bold text-emerald-500 dark:text-emerald-400">${item.discount_price}</span></div> : <span className="text-xs font-black text-sky-500 dark:text-sky-400 block">${item.price}</span>}</div>
                        </Link>
                      );
                    })}
                  </>
                ) : (<div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">No instant suggestions for "{searchQuery}"</div>)}
              </div>
            )}
          </div>
          </div>
        </section>

        <section className="space-y-4" id="categories">
          <div className="flex items-end justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-sky-600 dark:text-sky-400">Browse by collection</p>
              <h2 className="mt-1 text-xl font-black text-slate-900 dark:text-white sm:text-2xl">Choose your category</h2>
            </div>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[10px] font-black text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">{parentCategories.length} categories</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {visibleCategories.map((cat, index) => {
              const categoryImage = getCatalogImageUrl(cat.image_url);
              const popularSubcategories = subcategoriesFor(cat.name).slice(0, 6);
              return (
                <article key={cat.id} className="group overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-xl hover:shadow-sky-500/10 dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-sky-500/50">
                  <Link href={`/category/${encodeURIComponent(cat.name)}`} className="block">
                    <div className="relative h-32 overflow-hidden bg-gradient-to-br from-sky-100 via-white to-indigo-100 dark:from-slate-800 dark:via-slate-900 dark:to-slate-800">
                      {categoryImage ? <img src={categoryImage} alt={cat.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <span className="flex h-full items-center justify-center text-5xl text-slate-300 dark:text-slate-700">🎮</span>}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/10 to-transparent" />
                      <span className="absolute left-3 top-3 rounded-full border border-white/30 bg-slate-950/60 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-white backdrop-blur">Category {index + 1}</span>
                      <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 text-white">
                        <h3 className="text-xl font-black drop-shadow-md">{cat.name}</h3>
                        <span className="rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold backdrop-blur">{cat.product_count || 0}</span>
                      </div>
                    </div>
                  </Link>
                  <div className="p-3.5 sm:p-4">
                    <div className="mb-2 flex items-center justify-between gap-2"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Popular subcategories</p><span className="text-[10px] font-semibold text-slate-400">{cat.product_count || 0} products</span></div>
                    <div className="space-y-1">
                      {popularSubcategories.map((subcategory) => <Link key={subcategory.id} href={`/category/${encodeURIComponent(cat.name)}?subcategory=${encodeURIComponent(subcategory.subcategory || "")}`} className="flex items-center justify-between gap-3 rounded-xl border border-transparent px-2.5 py-2 text-xs font-bold text-slate-700 transition hover:border-sky-200 hover:bg-sky-50 hover:text-sky-700 dark:text-slate-300 dark:hover:border-sky-900/60 dark:hover:bg-sky-950/30 dark:hover:text-sky-300"><span className="min-w-0 truncate">{subcategory.subcategory}</span><span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">{subcategory.product_count || 0}</span></Link>)}
                    </div>
                    <Link href={`/category/${encodeURIComponent(cat.name)}`} className="mt-3 flex items-center justify-center rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-black text-sky-700 transition hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300 dark:hover:bg-sky-950/60">View all {cat.name} products <span className="ml-1">→</span></Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-t border-slate-200 dark:border-slate-800/80 pt-6">
            <div className="flex items-center gap-3"><h2 className="text-lg font-bold text-slate-900 dark:text-white">All Products</h2><span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[10px] font-black text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">{totalCatalogCount.toLocaleString("en-US")} products</span></div>
            <div className="relative w-full sm:w-auto">
              <select value={sortOption} onChange={(e) => setSortOption(e.target.value)} className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-300 text-xs font-semibold py-2.5 pl-4 pr-10 rounded-xl focus:outline-none focus:ring-1 focus:ring-sky-500 transition cursor-pointer shadow-sm"><option value="latest">Sort by: Latest Added</option><option value="price-asc">Price: Low to High</option><option value="price-desc">Price: High to Low</option><option value="name-asc">Name: A to Z</option><option value="name-desc">Name: Z to A</option></select>
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 pointer-events-none text-[10px]">▼</span>
            </div>
          </div>
          {filteredProducts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-500 dark:text-slate-400 text-sm shadow-sm">No products found matching your criteria.</div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {filteredProducts.map((product, index) => <ProductCard key={product.id} product={product} categories={categories} priority={index < 4} />)}
            </div>
          )}
          <InfiniteLoader loading={loadingMore} hasMore={hasMore} onLoadMore={loadMore} />
        </section>
      </main>
    </div>
  );
}
