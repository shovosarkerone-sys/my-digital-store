import { isFazerSource } from "@/lib/fazercards-source";

export interface StockProduct {
  source_url?: string | null;
  provider_stock?: number | null;
  voucher_codes?: string | null;
}

export function getVoucherStock(value?: string | null) {
  if (!value) return 0;
  return value.split("\n").map((item) => item.trim()).filter(Boolean).length;
}

/**
 * Provider products use the provider's numeric stock. Seller products use the
 * number of locally stored voucher codes. `null` means the provider did not
 * expose a numeric quantity, so the UI should say Available instead of 1.
 */
export function getProductStock(product: StockProduct): number | null {
  if (isFazerSource(product.source_url)) {
    return typeof product.provider_stock === "number" && Number.isFinite(product.provider_stock)
      ? Math.max(0, Math.floor(product.provider_stock))
      : null;
  }
  return getVoucherStock(product.voucher_codes);
}

export function getStockText(stock: number | null, suffix = "") {
  return stock === null ? `Available${suffix}` : `${stock}${suffix}`;
}
