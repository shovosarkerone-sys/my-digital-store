"use client";

import Link from "next/link";
import { getCatalogImageUrl } from "@/lib/fazercards-image";

export interface CatalogProduct {
  id: number;
  title: string;
  category: string;
  price: number;
  discount_price?: number | null;
  discount_until?: string | null;
  delivery_type?: "auto" | "manual";
  image_url: string | null;
  views?: number;
  seller_id?: string | null;
  seller_name?: string | null;
  voucher_codes?: string | null;
  sold_count?: number;
  source_url?: string | null;
}

function getStockCount(value?: string | null) {
  if (!value) return 0;
  return value.split("\n").map((item) => item.trim()).filter(Boolean).length;
}

export default function ProductCard({ product }: { product: CatalogProduct }) {
  const imageSrc = getCatalogImageUrl(product.image_url);
  const hasDiscount = Boolean(
    product.discount_price &&
      product.discount_price < product.price &&
      (!product.discount_until || new Date(product.discount_until) > new Date()),
  );
  const discountPercent = hasDiscount && product.price > 0
    ? Math.round(((product.price - product.discount_price!) / product.price) * 100)
    : 0;
  const isOfficial = !product.seller_id || product.seller_name === "Official Store" || product.seller_name === "FazerCards";
  const stock = getStockCount(product.voucher_codes);

  return (
    <Link
      href={`/product/${product.id}`}
      className="group flex min-w-0 flex-col overflow-hidden rounded-[1.35rem] border border-slate-200/80 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-xl hover:shadow-sky-500/10 dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-sky-500/50"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-slate-100 via-white to-sky-50 dark:from-slate-800 dark:via-slate-900 dark:to-slate-800">
        <span className="absolute inset-0 flex items-center justify-center text-4xl text-slate-300 dark:text-slate-700">🎮</span>
        {imageSrc && (
          <img
            src={imageSrc}
            alt={product.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="relative z-[1] h-full w-full object-cover transition duration-500 group-hover:scale-105"
            onError={(event) => { event.currentTarget.style.display = "none"; }}
          />
        )}
        <div className="absolute left-3 top-3 z-[2] flex items-center gap-1.5 rounded-full border border-white/30 bg-slate-950/70 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-white backdrop-blur-md">
          {product.delivery_type === "manual" ? "Manual" : "Instant"}
        </div>
        {hasDiscount && (
          <span className="absolute right-3 top-3 z-[2] rounded-full bg-rose-500 px-2.5 py-1 text-[9px] font-black text-white shadow-lg">
            -{discountPercent}%
          </span>
        )}
        <div className="absolute bottom-3 left-3 z-[2] flex items-center gap-2 text-[10px] font-semibold text-white drop-shadow-md">
          <span>👁️ {product.views || 0}</span>
          <span>•</span>
          <span>{product.sold_count || 0} sold</span>
        </div>
      </div>

      <div className="flex min-h-[10.5rem] flex-1 flex-col p-3.5 sm:p-4">
        <span className="mb-1.5 line-clamp-1 text-[9px] font-black uppercase tracking-[0.14em] text-sky-600 dark:text-sky-400">
          {product.category}
        </span>
        <h3 className="line-clamp-2 min-h-[2.6rem] text-sm font-extrabold leading-snug text-slate-900 transition group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-300">
          {product.title}
        </h3>

        <div className="mt-3 flex flex-wrap gap-1.5 text-[9px] font-bold">
          <span className="rounded-md border border-sky-500/20 bg-sky-500/10 px-2 py-1 text-sky-600 dark:text-sky-400">
            {isOfficial ? "✓ Official" : `🏪 ${product.seller_name || "Seller"}`}
          </span>
          {product.delivery_type !== "manual" && (
            <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-emerald-600 dark:text-emerald-400">
              Stock {stock}
            </span>
          )}
        </div>

        <div className="mt-auto flex items-end justify-between gap-2 pt-4">
          <div>
            <span className="mb-0.5 block text-[9px] font-semibold uppercase tracking-wider text-slate-400">Price</span>
            {hasDiscount && <span className="mr-1.5 text-[10px] text-slate-400 line-through">${product.price}</span>}
            <span className={`text-lg font-black ${hasDiscount ? "text-emerald-500" : "text-sky-600 dark:text-sky-400"}`}>
              ${hasDiscount ? product.discount_price : product.price}
            </span>
          </div>
          <span className="rounded-xl bg-sky-500 px-3 py-2 text-[10px] font-black text-white shadow-lg shadow-sky-500/20 transition group-hover:bg-sky-600">
            View →
          </span>
        </div>
      </div>
    </Link>
  );
}
