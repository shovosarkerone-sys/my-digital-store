import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fazerApi, FAZERCARDS_API_BASE } from "@/lib/fazercards";
import { makeFazerSource, type FazerField, type FazerKind } from "@/lib/fazercards-source";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";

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
    return new URL(value, FAZERCARDS_API_BASE).toString();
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

async function listCursor(path: string) {
  const items: any[] = [];
  let cursor = "";
  do {
    const query = new URLSearchParams({ limit: "100", include_ui: "1" });
    if (cursor) query.set("cursor", cursor);
    const result = await fazerApi<any>(`${path}?${query.toString()}`);
    items.push(...(result.items || []));
    cursor = result.meta?.next_cursor || "";
  } while (cursor);
  return items;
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

async function loadCatalog(): Promise<CatalogProduct[]> {
  const [gameCategories, giftCategories, topupCategories, manualCategories] = await Promise.all([
    listCursor("/api/v2/gamekeys"),
    listCursor("/api/v2/giftcards"),
    listCursor("/api/v2/topups"),
    fazerApi<any>("/api/v2/manual-services?include_ui=1").then((result) => result.items || []),
  ]);

  const gameProducts = (await mapLimit(gameCategories.filter((category) => category.game_id), 3, async (category: any) => {
    const result = await fazerApi<any>(`/api/v2/gamekeys/keys?game_id=${encodeURIComponent(category.game_id)}&include_ui=1`);
    return (result.keys || []).filter((offer: any) => offer.key_id).map((offer: any) => {
      const fields: FazerField[] = [];
      const stock = Number(offer.stock || 0);
      const title = `${result.GameName || category.name} — ${offer.name}`;
      return {
        kind: "game_key" as const,
        title,
        category: `Game Keys / ${result.region || category.region || "Global"}`,
        price: customerPrice(offer.price_usd),
        stock,
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "game_key", categoryId: String(category.game_id), offerId: String(offer.key_id), fields }),
        description: `Official game key for ${result.GameName || category.name}. Platform: ${result.platform || category.platform || "Digital"}. Instant delivery after payment confirmation.`,
        delivery_type: "auto" as const,
      };
    });
  })).flat();

  const giftProducts = (await mapLimit(giftCategories.filter((category) => category.category_id), 3, async (category: any) => {
    const result = await fazerApi<any>(`/api/v2/giftcards/cards?category_id=${encodeURIComponent(category.category_id)}&include_ui=1`);
    return (result.offers || []).filter((offer: any) => offer.card_id).map((offer: any) => {
      const title = `${result.name || category.name} — ${offer.name}`;
      return {
        kind: "gift_card" as const,
        title,
        category: "Gift Cards",
        price: customerPrice(offer.price_usd),
        stock: Number(offer.stock || 0),
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "gift_card", categoryId: String(category.category_id), offerId: String(offer.card_id), fields: [] }),
        description: `${result.name || category.name} digital gift card. Code delivered automatically after payment confirmation.`,
        delivery_type: "auto" as const,
      };
    });
  })).flat();

  const topupProducts = (await mapLimit(topupCategories.filter((category) => category.category_id), 3, async (category: any) => {
    const result = await fazerApi<any>(`/api/v2/topups/offers?category_id=${encodeURIComponent(category.category_id)}&include_ui=1`);
    return (result.offers || []).filter((offer: any) => offer.offer_id).map((offer: any) => {
      const fields = Array.isArray(offer.fields) ? (offer.fields as FazerField[]) : Array.isArray(result.fields) ? (result.fields as FazerField[]) : [];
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

  const manualProducts = (await mapLimit(manualCategories.filter((category: any) => category.id), 3, async (category: any) => {
    const result = await fazerApi<any>(`/api/v2/manual-services/${encodeURIComponent(category.id)}/offers?include_ui=1`);
    return (result.items || []).filter((offer: any) => offer.id).map((offer: any) => {
      const fields = Array.isArray(offer.fields) ? (offer.fields as FazerField[]) : Array.isArray(result.fields) ? (result.fields as FazerField[]) : [];
      return {
        kind: "manual_service" as const,
        title: `${result.category?.name || category.name} — ${offer.name}`,
        category: "Digital Services",
        price: customerPrice(offer.price_usd),
        stock: Math.max(0, Number(offer.stock ?? 1)),
        image_url: absoluteImageUrl(result.imageurl || category.imageurl),
        source_url: makeFazerSource({ kind: "manual_service", categoryId: String(category.id), offerId: String(offer.id), fields }),
        description: `${result.info || category.info || "Digital service fulfilled by FazerCards."}${fieldsText(fields)}`,
        delivery_type: "manual" as const,
      };
    });
  })).flat();

  return [...gameProducts, ...giftProducts, ...topupProducts, ...manualProducts]
    .filter((product) => product.price > 0 && product.source_url.startsWith("fazercards://"));
}

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = db();
    const catalog = await loadCatalog();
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
        const { data } = await supabase.from("categories").insert({ name, image_url: image }).select("id,name,image_url").single();
        if (data) categoryMap.set(name, data);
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
      } else if (item.stock > 0) {
        const { error } = await supabase.from("products").insert({
          ...payload,
          source_url: item.source_url,
          views: 0,
          sold_count: 0,
        });
        if (error) throw error;
        added++;
      }
    }

    return NextResponse.json({
      success: true,
      provider: "FazerCards",
      catalog_count: catalog.length,
      added,
      updated,
      hidden_out_of_stock: hidden,
      markup_percent: Number(process.env.FAZERCARDS_MARKUP_PERCENT || "10"),
      api_base: FAZERCARDS_API_BASE,
    });
  } catch (error: any) {
    console.error("FazerCards catalog sync failed:", error);
    return NextResponse.json({ success: false, error: error.message || "FazerCards sync failed." }, { status: 500 });
  }
}
