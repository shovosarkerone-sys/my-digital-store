import { isFazerSource } from "@/lib/fazercards-source";

export interface StockProduct {
  source_url?: string | null;
  provider_stock?: number | null;
  voucher_stock?: number | null;
  // Kept for authenticated seller-dashboard records that still come from the
  // base table. Public catalog views never return this field.
  voucher_codes?: string | null;
}

export function getVoucherStock(value?: string | null) {
  if (!value) return 0;
  return value.split("\n").map((item) => item.trim()).filter(Boolean).length;
}

/**
 * Provider products use the provider's numeric stock. Public catalog views
 * expose only voucher_stock, while authenticated seller records may still
 * contain voucher_codes.
 */
export function getProductStock(product: StockProduct): number | null {
  if (isFazerSource(product.source_url)) {
    return typeof product.provider_stock === "number" && Number.isFinite(product.provider_stock)
      ? Math.max(0, Math.floor(product.provider_stock))
      : null;
  }
  if (typeof product.voucher_stock === "number" && Number.isFinite(product.voucher_stock)) {
    return Math.max(0, Math.floor(product.voucher_stock));
  }
  return getVoucherStock(product.voucher_codes);
}

export function getStockText(stock: number | null, suffix = "") {
  return stock === null ? `Available${suffix}` : `${stock}${suffix}`;
}
