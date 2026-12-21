"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getCatalogImageUrl } from "@/lib/fazercards-image";
import { getCategoryImageUrl, getEffectiveCatalogImageUrl, type CategoryImageEntry } from "@/lib/catalog-image";
import { getProductStock } from "@/lib/product-stock";
import { rememberScrollPosition } from "@/lib/scroll-restoration";

export interface CatalogProduct {
  id: number;
  title: string;
  category: string;
  parent_category?: string | null;
  subcategory?: string | null;
  price: number;
  discount_price?: number | null;
  discount_until?: string | null;
  delivery_type?: "auto" | "manual";
  image_url: string | null;
  views?: number;
  seller_id?: string | null;
  seller_name?: string | null;
  voucher_stock?: number | null;
  sold_count?: number;
  source_url?: string | null;
  provider_stock?: number | null;
  provider_stock_updated_at?: string | null;
}

export default function ProductCard({
  product,
  categories = [],
  priority = false,
}: {
  product: CatalogProduct;
  categories?: CategoryImageEntry[];
  priority?: boolean;
}) {
  const categoryImageSrc = getCatalogImageUrl(getCategoryImageUrl(product, categories));
  const originalImageSrc = getCatalogImageUrl(product.image_url);
  const preferredImageSrc = getCatalogImageUrl(getEffectiveCatalogImageUrl(product, categories));
  const [currentImageSrc, setCurrentImageSrc] = useState(preferredImageSrc);
  const [imageStatus, setImageStatus] = useState<"loading" | "loaded" | "error">(preferredImageSrc ? "loading" : "error");

  useEffect(() => {
    setCurrentImageSrc(preferredImageSrc);
    setImageStatus(preferredImageSrc ? "loading" : "error");
  }, [preferredImageSrc]);

  const hasDiscount = Boolean(
    product.discount_price &&
      product.discount_price < product.price &&
      (!product.discount_until || new Date(product.discount_until) > new Date()),
  );
  const discountPercent = hasDiscount && product.price > 0
    ? Math.round(((product.price - product.discount_price!) / product.price) * 100)
    : 0;
  const isOfficial = !product.seller_id || product.seller_name === "Official Store" || product.seller_name === "FazerCards";
  const stock = getProductStock(product);

  return (
    <Link
      href={`/product/${product.id}`}
      onClick={rememberScrollPosition}
      className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:border-sky-300 hover:shadow-xl hover:shadow-sky-500/10 sm:rounded-[1.35rem] dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-sky-500/50"
      style={{ contentVisibility: "auto", containIntrinsicSize: "320px" }}
    >
      <div className="relative aspect-square overflow-hidden bg-gradient-to-br from-slate-100 via-white to-sky-50 sm:aspect-[4/3] dark:from-slate-800 dark:via-slate-900 dark:to-slate-800">
        {imageStatus === "loading" && (
          <span className="absolute inset-0 flex items-center justify-center text-slate-400 dark:text-slate-600" aria-label="Loading image">
            <span className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-sky-500 dark:border-slate-700 dark:border-t-sky-400" />
          </span>
        )}
        {imageStatus === "error" && (
          <span className="absolute inset-0 flex items-center justify-center text-3xl text-slate-300 sm:text-4xl dark:text-slate-700" aria-hidden="true">🎮</span>
        )}
        {currentImageSrc && imageStatus !== "error" && (
          <img
            src={currentImageSrc}
            alt={product.title}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            referrerPolicy="no-referrer"
            className="relative z-[1] h-full w-full object-cover transition duration-500 group-hover:scale-105"
            onLoad={() => setImageStatus("loaded")}
            onError={() => {
              if (categoryImageSrc && originalImageSrc && currentImageSrc === categoryImageSrc && originalImageSrc !== categoryImageSrc) {
                setCurrentImageSrc(originalImageSrc);
                setImageStatus("loading");
              } else {
                setImageStatus("error");
              }
            }}
          />
        )}
        <div className="absolute left-2 top-2 z-[2] flex items-center gap-1 rounded-full border border-white/30 bg-slate-950/70 px-2 py-1 text-[8px] font-bold uppercase tracking-wide text-white backdrop-blur-md sm:left-3 sm:top-3 sm:gap-1.5 sm:px-2.5 sm:text-[9px]">
          {product.delivery_type === "manual" ? "Manual" : "Instant"}
        </div>
        {hasDiscount && (
          <span className="absolute right-2 top-2 z-[2] rounded-full bg-rose-500 px-2 py-1 text-[8px] font-black text-white shadow-lg sm:right-3 sm:top-3 sm:px-2.5 sm:text-[9px]">
            -{discountPercent}%
          </span>
        )}
        <div className="absolute bottom-2 left-2 z-[2] flex items-center gap-1 text-[9px] font-semibold text-white drop-shadow-md sm:bottom-3 sm:left-3 sm:gap-2 sm:text-[10px]">
          <span>👁️ {product.views || 0}</span>
          <span>•</span>
          <span>{product.sold_count || 0} sold</span>
        </div>
      </div>

      <div className="flex min-h-[10.25rem] flex-1 flex-col p-2.5 sm:min-h-[11.25rem] sm:p-4">
        <span className="mb-1 line-clamp-1 text-[8px] font-black uppercase tracking-[0.1em] text-sky-600 sm:mb-1.5 sm:text-[9px] sm:tracking-[0.14em] dark:text-sky-400">
          {product.subcategory || product.category}
        </span>
        <h3
          title={product.title}
          className="line-clamp-3 min-w-0 min-h-[3.15rem] overflow-hidden break-words text-[11px] font-extrabold leading-[1.35] text-slate-900 transition group-hover:text-sky-600 sm:min-h-[3.75rem] sm:text-sm sm:leading-snug dark:text-white dark:group-hover:text-sky-300"
        >
          {product.title}
        </h3>

        <div className="mt-2 flex flex-wrap gap-1 text-[8px] font-bold sm:mt-3 sm:gap-1.5 sm:text-[9px]">
          <span className="rounded-md border border-sky-500/20 bg-sky-500/10 px-1.5 py-1 text-sky-600 sm:px-2 dark:text-sky-400">
            {isOfficial ? "✓ Official" : `🏪 ${product.seller_name || "Seller"}`}
          </span>
          {product.delivery_type !== "manual" && (
            <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-1 text-emerald-600 sm:px-2 dark:text-emerald-400">
              Stock {stock === null ? "Available" : stock}
            </span>
          )}
        </div>

        <div className="mt-auto flex items-end justify-between gap-1 pt-3 sm:gap-2 sm:pt-4">
          <div>
            <span className="mb-0.5 block text-[8px] font-semibold uppercase tracking-wider text-slate-400 sm:text-[9px]">Price</span>
            {hasDiscount && <span className="mr-1.5 text-[10px] text-slate-400 line-through">${product.price}</span>}
            <span className={`text-base font-black sm:text-lg ${hasDiscount ? "text-emerald-500" : "text-sky-600 dark:text-sky-400"}`}>
              ${hasDiscount ? product.discount_price : product.price}
            </span>
          </div>
          <span className="rounded-lg bg-sky-500 px-2 py-1.5 text-[9px] font-black text-white shadow-lg shadow-sky-500/20 transition group-hover:bg-sky-600 sm:rounded-xl sm:px-3 sm:py-2 sm:text-[10px]">
            View →
          </span>
        </div>
      </div>
    </Link>
  );
}
