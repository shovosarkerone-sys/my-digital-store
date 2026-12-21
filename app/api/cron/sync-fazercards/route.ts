import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fazerApi, FAZERCARDS_API_BASE } from "@/lib/fazercards";
import { classifyFazerProduct, makeFazerSource, type FazerField, type FazerKind } from "@/lib/fazercards-source";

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
  parent_category?: string;
  subcategory?: string;
  price: number;
  stock: number | null;
  image_url: string | null;
  source_url: string;
  description: string;
  delivery_type: "auto" | "manual";
};

function numericStock(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
}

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
          category: "Software",
          price: customerPrice(offer.price_usd),
          stock: numericStock(offer.stock),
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
        category: "Games",
        price: customerPrice(offer.price_usd),
        stock: numericStock(offer.stock),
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
        stock: numericStock(offer.stock),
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
        category: "Games",
        price: customerPrice(offer.price_usd),
        stock: numericStock(offer.stock),
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "topup", categoryId: String(category.category_id), offerId: String(offer.offer_id), fields }),
        description: `${result.name || category.name} top-up. Your player information will be collected securely at checkout.${fieldsText(fields)}`,
        delivery_type: "auto" as const,
      };
    });
  })).flat();
  return { products, nextCursor: page.nextCursor, total: page.total };
}

async function refreshCategoryCounts(supabase: ReturnType<typeof db>, entries: Array<{ parent: string; subcategory: string }>) {
  const touched = new Map<string, { parent: string; subcategory: string }>();
  for (const entry of entries) {
    touched.set(`${entry.parent}\u0000${entry.subcategory}`, entry);
    touched.set(`${entry.parent}\u0000`, { parent: entry.parent, subcategory: "" });
  }

  for (const entry of touched.values()) {
    let query = supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("parent_category", entry.parent)
      .not("voucher_codes", "is", null)
      .neq("voucher_codes", "");
    if (entry.subcategory) query = query.eq("subcategory", entry.subcategory);
    const { count } = await query;
    const name = entry.subcategory ? `${entry.parent} / ${entry.subcategory}` : entry.parent;
    await supabase.from("categories").update({ product_count: count || 0 }).eq("name", name);
  }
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

  const classifiedCatalog = catalog.map((item) => {
    const classification = classifyFazerProduct(item.kind, item.title);
    return { item, classification };
  });

  const categoryEntries = new Map<string, { name: string; parent: string; subcategory: string; image_url: string | null }>();
  for (const { item, classification } of classifiedCatalog) {
    const parentKey = `${classification.parent_category}\u0000`;
    const subKey = `${classification.parent_category}\u0000${classification.subcategory}`;
    if (!categoryEntries.has(parentKey)) categoryEntries.set(parentKey, {
      name: classification.parent_category,
      parent: classification.parent_category,
      subcategory: "",
      image_url: item.image_url,
    });
    if (!categoryEntries.has(subKey)) categoryEntries.set(subKey, {
      name: `${classification.parent_category} / ${classification.subcategory}`,
      parent: classification.parent_category,
      subcategory: classification.subcategory,
      image_url: item.image_url,
    });
  }

  const { data: existingCategories } = await supabase.from("categories").select("id,name,image_url,parent_category,subcategory");
  const categoryMap = new Map<string, any>((existingCategories || []).map((item) => [item.name, item]));
  for (const entry of categoryEntries.values()) {
    if (!categoryMap.has(entry.name)) {
      const { data, error } = await supabase.from("categories").insert({
        name: entry.name,
        parent_category: entry.parent,
        subcategory: entry.subcategory || null,
        image_url: entry.image_url,
        product_count: 0,
      }).select("id,name,image_url,parent_category,subcategory").single();
      if (!error && data) categoryMap.set(entry.name, data);
    }
  }

  let added = 0;
  let updated = 0;
  let hidden = 0;
  for (const { item, classification } of classifiedCatalog) {
    const payload = {
      title: item.title,
      category: classification.parent_category,
      parent_category: classification.parent_category,
      subcategory: classification.subcategory,
      price: item.price,
      image_url: item.image_url,
      description: item.description,
      delivery_type: item.delivery_type,
      seller_name: "FazerCards",
      provider_stock: item.stock,
      provider_stock_updated_at: new Date().toISOString(),
      // This marker only controls visibility for provider products. The UI
      // reads provider_stock for the actual number and never counts this as 1.
      voucher_codes: item.stock === null || item.stock > 0 ? "FAZERCARDS_STOCK_AVAILABLE" : "",
    };
    const existingId = existingMap.get(item.source_url);
    if (existingId) {
      const { error } = await supabase.from("products").update(payload).eq("id", existingId);
      if (error) throw error;
      updated++;
      if (item.stock === 0) hidden++;
    } else {
      const { data, error } = await supabase.from("products").insert({ ...payload, source_url: item.source_url, views: 0, sold_count: 0 }).select("id").single();
      if (error) {
        if (error.code !== "23505") throw error;
        const { data: collision, error: collisionError } = await supabase.from("products").select("id").eq("source_url", item.source_url).maybeSingle();
        if (collisionError || !collision) throw collisionError || new Error(`Could not resolve duplicate source: ${item.source_url}`);
        existingMap.set(item.source_url, collision.id);
        const { error: updateError } = await supabase.from("products").update(payload).eq("id", collision.id);
        if (updateError) throw updateError;
        updated++;
      } else {
        existingMap.set(item.source_url, data.id);
        added++;
      }
      if (item.stock === 0) hidden++;
    }
  }

  await refreshCategoryCounts(supabase, Array.from(categoryEntries.values()).map((entry) => ({ parent: entry.parent, subcategory: entry.subcategory })));
  return { added, updated, hidden };
}

async function refreshProviderStock(supabase: ReturnType<typeof db>, catalog: CatalogProduct[]) {
  const stockRows = catalog.map((item) => ({
    source_url: item.source_url,
    stock: item.stock,
  }));
  const { data, error } = await supabase.rpc("update_fazercards_provider_stock", {
    stock_rows: stockRows,
  });
  if (error) throw error;

  await refreshCategoryCounts(supabase, catalog.map((item) => {
    const classification = classifyFazerProduct(item.kind, item.title);
    return { parent: classification.parent_category, subcategory: classification.subcategory };
  }));

  return {
    added: 0,
    updated: Number(data || 0),
    hidden: catalog.filter((item) => item.stock === 0).length,
  };
}

async function readState(supabase: ReturnType<typeof db>, family: Family) {
  const { data, error } = await supabase.from("provider_sync_state").select("cursor,completed_at,cursor_history").eq("provider", PROVIDER).eq("family", family).maybeSingle();
  if (error) throw error;
  return {
    cursor: data?.cursor || null,
    completedAt: data?.completed_at || null,
    cursorHistory: Array.isArray(data?.cursor_history) ? data.cursor_history as string[] : [],
  };
}

async function writeState(supabase: ReturnType<typeof db>, family: Family, cursor: string | null, cursorHistory: string[], lastError: string | null = null) {
  const { error } = await supabase.from("provider_sync_state").upsert({
    provider: PROVIDER,
    family,
    cursor,
    cursor_history: cursorHistory,
    completed_at: cursor ? null : new Date().toISOString(),
    updated_at: new Date().toISOString(),
    last_error: lastError,
  }, { onConflict: "provider,family" });
  if (error) throw error;
}

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const requestedFamily = url.searchParams.get("family");
  const stockOnly = ["1", "true", "yes"].includes(String(url.searchParams.get("stock") || "").toLowerCase());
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
    let cursorHistory: string[] = [];
    try {
      const state = await readState(supabase, family);
      currentCursor = state.cursor;
      // A completed stock pass starts a fresh cursor cycle. Do not let the
      // previous catalog-sync history make the first stock page look repeated.
      cursorHistory = stockOnly && !state.cursor ? [] : state.cursorHistory;
      const batch = await loadFamilyBatch(family, state.cursor, batchSize);
      const sync = stockOnly
        ? await refreshProviderStock(supabase, batch.products as CatalogProduct[])
        : await syncProducts(supabase, batch.products as CatalogProduct[]);
      const history = Array.from(new Set([...cursorHistory, ...(currentCursor ? [currentCursor] : [])])).slice(-1000);
      const repeatedCursor = Boolean(batch.nextCursor && history.includes(batch.nextCursor));
      const nextCursor = repeatedCursor ? null : batch.nextCursor;
      if (nextCursor) history.push(nextCursor);
      await writeState(supabase, family, nextCursor, history);
      results.push({
        family,
        processed_categories: family === "manual" ? null : batchSize,
        catalog_count: batch.products.length,
        provider_total: batch.total,
        mode: stockOnly ? "stock" : "catalog",
        next_cursor: nextCursor,
        repeated_cursor: repeatedCursor,
        complete: !nextCursor,
        ...sync,
      });
    } catch (error: any) {
      console.error(`FazerCards ${family} sync failed:`, error);
      try {
        await writeState(supabase, family, currentCursor, cursorHistory, String(error?.message || "Sync failed").slice(0, 500));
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
