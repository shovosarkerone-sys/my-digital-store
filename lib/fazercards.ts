import { parseFazerSource, type FazerProductMeta } from "@/lib/fazercards-source";

export const FAZERCARDS_API_BASE = "https://api.fzr.cards";

let requestQueue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

function sleep(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForRequestSlot() {
  let release!: () => void;
  const previous = requestQueue;
  requestQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const interval = Math.max(200, Number(process.env.FAZERCARDS_REQUEST_INTERVAL_MS || "250"));
    const wait = Math.max(0, interval - (Date.now() - lastRequestAt));
    if (wait) await sleep(wait);
    lastRequestAt = Date.now();
  } finally {
    release();
  }
}

function getApiKey() {
  const key = process.env.FAZERCARDS_API_KEY;
  if (!key) throw new Error("FAZERCARDS_API_KEY is not configured.");
  return key;
}

export async function fazerApi<T = any>(path: string, init: RequestInit = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await waitForRequestSlot();
    const response = await fetch(`${FAZERCARDS_API_BASE}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "X-API-Key": getApiKey(),
        ...(init.headers || {}),
      },
    });

    const payload = await response.json().catch(() => null);
    if (response.status === 429 && attempt < 3) {
      const headerSeconds = Number(response.headers.get("retry-after") || "0");
      const bodyMessage = String(payload?.error || payload?.message || "");
      const bodySeconds = Number(bodyMessage.match(/(\d+)\s*s/i)?.[1] || "0");
      const retryMs = Math.min(60000, Math.max(1000, (headerSeconds || bodySeconds || 10) * 1000));
      await sleep(retryMs);
      continue;
    }
    if (!response.ok || payload?.ok === false) {
      const message = payload?.error || payload?.message || `FazerCards API returned ${response.status}.`;
      throw new Error(message);
    }
    return (payload?.data ?? payload) as T;
  }
  throw new Error("FazerCards API rate limit persisted after retries.");
}

function orderBody(meta: FazerProductMeta, fields: Record<string, string>) {
  if (meta.kind === "game_key") {
    return {
      path: "/api/v2/gamekeys/order",
      body: { game_id: meta.categoryId, key_id: meta.offerId, quantity: 1 },
    };
  }
  if (meta.kind === "gift_card") {
    return {
      path: "/api/v2/giftcards/order",
      body: { category_id: meta.categoryId, card_id: meta.offerId, quantity: 1 },
    };
  }
  if (meta.kind === "topup") {
    return {
      path: "/api/v2/topups/order",
      body: { category_id: meta.categoryId, offer_id: meta.offerId, fields },
    };
  }
  return {
    path: "/api/v2/manual-services/order",
    body: { manual_service_id: meta.categoryId, product_id: meta.offerId, fields },
  };
}

export async function placeFazerOrder(sourceUrl: string, fields: Record<string, string> = {}, idempotencyKey?: string) {
  const meta = parseFazerSource(sourceUrl);
  if (!meta) throw new Error("This product is not linked to FazerCards.");
  const { path, body } = orderBody(meta, fields);
  return fazerApi<any>(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey || `inskeys-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify(body),
  });
}

/** Read the reseller wallet before accepting a customer payment. */
export async function getFazerBalance() {
  const result = await fazerApi<any>("/api/v2/balance");
  const raw = result?.balance ?? result?.wallet_balance ?? result?.amount ?? result;
  const balance = Number(raw);
  if (!Number.isFinite(balance)) throw new Error("FazerCards returned an invalid wallet balance.");
  return balance;
}

export function extractFazerOrderId(result: any): string | null {
  const root = result?.data ?? result;
  const order = root?.order || root;
  const id = order?.id || order?.order_id || order?.public_id || root?.order_id || root?.orderId;
  return id ? String(id) : null;
}

function extractValue(value: any): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const values = value.map(extractValue).filter(Boolean) as string[];
    return values.length ? values.join("\n") : null;
  }
  if (value && typeof value === "object") {
    for (const key of ["code", "key", "value", "content", "delivery_content", "deliveryContent"]) {
      const found = extractValue(value[key]);
      if (found) return found;
    }
  }
  return null;
}

export function extractFazerDelivery(result: any): string | null {
  const root = result?.data ?? result;
  const order = root?.order || root;
  for (const key of ["cards", "keys", "codes", "delivery_content", "deliveryContent", "code", "key"]) {
    const found = extractValue(order?.[key]);
    if (found) return found;
  }
  return null;
}

export function fazerPendingMarker(orderId: string) {
  return `FAZERCARDS_ORDER_PENDING:${orderId}`;
}

export function fazerErrorMarker() {
  return "FAZERCARDS_ORDER_ERROR";
}

export function isFazerPendingMarker(value?: string | null) {
  return Boolean(value && value.startsWith("FAZERCARDS_ORDER_PENDING:"));
}

export function fazerOrderIdFromMarker(value?: string | null) {
  if (!isFazerPendingMarker(value)) return null;
  return value!.slice("FAZERCARDS_ORDER_PENDING:".length).trim() || null;
}

export async function getFazerOrder(orderId: string) {
  return fazerApi<any>(`/api/v2/orders/${encodeURIComponent(orderId)}`);
}
