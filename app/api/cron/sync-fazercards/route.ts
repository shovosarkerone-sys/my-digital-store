import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fazerApi, FAZERCARDS_API_BASE } from "@/lib/fazercards";
import { makeFazerSource, type FazerField, type FazerKind } from "@/lib/fazercards-source";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";
const PROVIDER = "FazerCards";
type Family = "gamekeys" | "giftcards" | "topups" | "manual";
const FAMILIES: Family[] = ["gamekeys", "giftcards", "topups", "manual"];

type CatalogProduct = {
  kind: FazerKind;
  title: string;
  category: string;
  price: number;
  stock: number;
  image_url: string | null;
  source_url: string;
  description: string;
  delivery_type: "auto" | "manual";
};

function db() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  return createClient(SUPABASE_URL, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

function absoluteImageUrl(value?: string | null) {
  if (!value) return null;
  try {
    const absolute = new URL(value, FAZERCARDS_API_BASE).toString();
    const host = new URL(absolute).hostname;
    if (host === "reseller.fazercards.com" || host === "api.fzr.cards") {
      return `/api/media/fazercards?url=${encodeURIComponent(absolute)}`;
    }
    return absolute;
  } catch {
    return null;
  }
}

function customerPrice(value: unknown) {
  const supplierPrice = Number(value);
  if (!Number.isFinite(supplierPrice) || supplierPrice <= 0) return 0;
  const markup = Number(process.env.FAZERCARDS_MARKUP_PERCENT || "10");
  return Math.max(0.01, Math.round(supplierPrice * (1 + markup / 100) * 100) / 100);
}

function fieldsText(fields: FazerField[]) {
  if (!fields.length) return "";
  return `\n\nBuyer information required at checkout: ${fields.map((field) => field.label || field.key).join(", ")}.`;
}

function clampBatch(value: string | null) {
  const parsed = Number(value || process.env.FAZERCARDS_BATCH_SIZE || "25");
  return Math.min(80, Math.max(1, Number.isFinite(parsed) ? Math.floor(parsed) : 25));
}

async function listPage(path: string, cursor: string | null, limit: number) {
  const query = new URLSearchParams({ limit: String(limit), include_ui: "1" });
  if (cursor) query.set("cursor", cursor);
  const result = await fazerApi<any>(`${path}?${query.toString()}`);
  return {
    items: Array.isArray(result.items) ? result.items : [],
    nextCursor: result.meta?.next_cursor || null,
    total: result.meta?.total || null,
  };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function loadFamilyBatch(family: Family, cursor: string | null, batchSize: number) {
  if (family === "manual") {
    const serviceResult = await fazerApi<any>("/api/v2/manual-services?include_ui=1");
    const services = Array.isArray(serviceResult.items) ? serviceResult.items : [];
    const products = (await mapLimit(services.filter((service: any) => service.id), 3, async (service: any) => {
      const result = await fazerApi<any>(`/api/v2/manual-services/${encodeURIComponent(service.id)}/offers?include_ui=1`);
      return (result.items || []).filter((offer: any) => offer.id).map((offer: any) => {
        const fields = Array.isArray(offer.fields) ? offer.fields as FazerField[] : Array.isArray(result.fields) ? result.fields as FazerField[] : [];
        return {
          kind: "manual_service" as const,
          title: `${result.category?.name || service.name} — ${offer.name}`,
          category: "Digital Services",
          price: customerPrice(offer.price_usd),
          stock: Math.max(0, Number(offer.stock ?? 1)),
          image_url: absoluteImageUrl(result.imageurl || service.imageurl),
          source_url: makeFazerSource({ kind: "manual_service", categoryId: String(service.id), offerId: String(offer.id), fields }),
          description: `${result.info || service.info || "Digital service fulfilled by FazerCards."}${fieldsText(fields)}`,
          delivery_type: "manual" as const,
        };
      });
    })).flat();
    return { products, nextCursor: null, total: services.length };
  }

  if (family === "gamekeys") {
    const page = await listPage("/api/v2/gamekeys", cursor, batchSize);
    const products = (await mapLimit(page.items.filter((category: any) => category.game_id), 4, async (category: any) => {
      const result = await fazerApi<any>(`/api/v2/gamekeys/keys?game_id=${encodeURIComponent(category.game_id)}&include_ui=1`);
      return (result.keys || []).filter((offer: any) => offer.key_id).map((offer: any) => ({
        kind: "game_key" as const,
        title: `${result.GameName || category.name} — ${offer.name}`,
        category: `Game Keys / ${result.region || category.region || "Global"}`,
        price: customerPrice(offer.price_usd),
        stock: Math.max(0, Number(offer.stock || 0)),
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "game_key", categoryId: String(category.game_id), offerId: String(offer.key_id), fields: [] }),
        description: `Official game key for ${result.GameName || category.name}. Platform: ${result.platform || category.platform || "Digital"}. Instant delivery after payment confirmation.`,
        delivery_type: "auto" as const,
      }));
    })).flat();
    return { products, nextCursor: page.nextCursor, total: page.total };
  }

  if (family === "giftcards") {
    const page = await listPage("/api/v2/giftcards", cursor, batchSize);
    const products = (await mapLimit(page.items.filter((category: any) => category.category_id), 4, async (category: any) => {
      const result = await fazerApi<any>(`/api/v2/giftcards/cards?category_id=${encodeURIComponent(category.category_id)}&include_ui=1`);
      return (result.offers || []).filter((offer: any) => offer.card_id).map((offer: any) => ({
        kind: "gift_card" as const,
        title: `${result.name || category.name} — ${offer.name}`,
        category: "Gift Cards",
        price: customerPrice(offer.price_usd),
        stock: Math.max(0, Number(offer.stock || 0)),
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "gift_card", categoryId: String(category.category_id), offerId: String(offer.card_id), fields: [] }),
        description: `${result.name || category.name} digital gift card. Code delivered automatically after payment confirmation.`,
        delivery_type: "auto" as const,
      }));
    })).flat();
    return { products, nextCursor: page.nextCursor, total: page.total };
  }

  const page = await listPage("/api/v2/topups", cursor, batchSize);
  const products = (await mapLimit(page.items.filter((category: any) => category.category_id), 4, async (category: any) => {
    const result = await fazerApi<any>(`/api/v2/topups/offers?category_id=${encodeURIComponent(category.category_id)}&include_ui=1`);
    return (result.offers || []).filter((offer: any) => offer.offer_id).map((offer: any) => {
      const fields = Array.isArray(offer.fields) ? offer.fields as FazerField[] : Array.isArray(result.fields) ? result.fields as FazerField[] : [];
      return {
        kind: "topup" as const,
        title: `${result.name || category.name} — ${offer.name}`,
        category: "Game Top-Up",
        price: customerPrice(offer.price_usd),
        stock: Math.max(0, Number(offer.stock ?? 1)),
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "topup", categoryId: String(category.category_id), offerId: String(offer.offer_id), fields }),
        description: `${result.name || category.name} top-up. Your player information will be collected securely at checkout.${fieldsText(fields)}`,
        delivery_type: "auto" as const,
      };
    });
  })).flat();
  return { products, nextCursor: page.nextCursor, total: page.total };
}

async function syncProducts(supabase: ReturnType<typeof db>, catalog: CatalogProduct[]) {
  const { data: existingProducts, error: existingError } = await supabase
    .from("products")
    .select("id,source_url")
    .not("source_url", "is", null);
  if (existingError) throw existingError;

  const existingMap = new Map<string, number>();
  for (const item of existingProducts || []) {
    if (item.source_url) existingMap.set(item.source_url, item.id);
  }

  const categoryNames = Array.from(new Set(catalog.filter((item) => item.stock > 0).map((item) => item.category)));
  const { data: existingCategories } = await supabase.from("categories").select("id,name,image_url");
  const categoryMap = new Map<string, any>((existingCategories || []).map((item) => [item.name, item]));
  for (const name of categoryNames) {
    if (!categoryMap.has(name)) {
      const image = catalog.find((item) => item.category === name && item.image_url)?.image_url || null;
      const { data, error } = await supabase.from("categories").insert({ name, image_url: image }).select("id,name,image_url").single();
      if (!error && data) categoryMap.set(name, data);
    }
  }

  let added = 0;
  let updated = 0;
  let hidden = 0;
  for (const item of catalog) {
    const payload = {
      title: item.title,
      category: item.category,
      price: item.price,
      image_url: item.image_url,
      description: item.description,
      delivery_type: item.delivery_type,
      seller_name: "FazerCards",
      voucher_codes: item.stock > 0 ? "FAZERCARDS_STOCK_AVAILABLE" : "",
    };
    const existingId = existingMap.get(item.source_url);
    if (existingId) {
      const { error } = await supabase.from("products").update(payload).eq("id", existingId);
      if (error) throw error;
      updated++;
      if (item.stock <= 0) hidden++;
    } else {
      const { error } = await supabase.from("products").insert({ ...payload, source_url: item.source_url, views: 0, sold_count: 0 });
      if (error) throw error;
      added++;
      if (item.stock <= 0) hidden++;
    }
  }
  return { added, updated, hidden };
}

async function readState(supabase: ReturnType<typeof db>, family: Family) {
  const { data, error } = await supabase.from("provider_sync_state").select("cursor,completed_at").eq("provider", PROVIDER).eq("family", family).maybeSingle();
  if (error) throw error;
  return { cursor: data?.cursor || null, completedAt: data?.completed_at || null };
}

async function writeState(supabase: ReturnType<typeof db>, family: Family, cursor: string | null, lastError: string | null = null) {
  const { error } = await supabase.from("provider_sync_state").upsert({
    provider: PROVIDER,
    family,
    cursor,
    completed_at: cursor ? null : new Date().toISOString(),
    updated_at: new Date().toISOString(),
    last_error: lastError,
  }, { onConflict: "provider,family" });
  if (error) throw error;
}

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const requestedFamily = url.searchParams.get("family");
  const families: Family[] = requestedFamily === "all" || !requestedFamily
    ? FAMILIES
    : FAMILIES.includes(requestedFamily as Family)
      ? [requestedFamily as Family]
      : ["gamekeys"];
  const batchSize = clampBatch(url.searchParams.get("batch"));

  const supabase = db();
  const results: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  for (const family of families) {
    let currentCursor: string | null = null;
    try {
      const state = await readState(supabase, family);
      currentCursor = state.cursor;
      const batch = await loadFamilyBatch(family, state.cursor, batchSize);
      const sync = await syncProducts(supabase, batch.products as CatalogProduct[]);
      await writeState(supabase, family, batch.nextCursor);
      results.push({
        family,
        processed_categories: family === "manual" ? null : batchSize,
        catalog_count: batch.products.length,
        next_cursor: batch.nextCursor,
        complete: !batch.nextCursor,
        ...sync,
      });
    } catch (error: any) {
      console.error(`FazerCards ${family} sync failed:`, error);
      try {
        await writeState(supabase, family, currentCursor, String(error?.message || "Sync failed").slice(0, 500));
      } catch (stateError) {
        console.error("Could not persist FazerCards sync error:", stateError);
      }
      errors.push({ family, error: error?.message || "FazerCards sync failed." });
    }
  }

  return NextResponse.json({
    success: errors.length === 0,
    provider: PROVIDER,
    families: results,
    errors,
    markup_percent: Number(process.env.FAZERCARDS_MARKUP_PERCENT || "10"),
    api_base: FAZERCARDS_API_BASE,
  }, { status: errors.length === 0 ? 200 : results.length ? 207 : 500 });
}
