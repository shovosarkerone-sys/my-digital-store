export type FazerKind = "game_key" | "gift_card" | "topup" | "manual_service";

export type FazerCatalogParent = "Games" | "Gift Cards" | "Software";

export interface FazerCatalogClassification {
  parent_category: FazerCatalogParent;
  subcategory: string;
}

export interface FazerField {
  key: string;
  label?: string;
  type?: string;
  options?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface FazerProductMeta {
  kind: FazerKind;
  categoryId: string;
  offerId: string;
  fields: FazerField[];
}

const PREFIX = "fazercards://";

function cleanSubcategory(value: string) {
  return value
    .replace(/\s*[·•]\s*instant use\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim() || "Other";
}

function normalizeBrandSubcategory(value: string) {
  const name = cleanSubcategory(value);
  const lower = name.toLowerCase();
  if (lower.includes("pubg")) return "PUBG Mobile";
  if (lower.includes("amazon")) return "Amazon";
  if (lower.includes("apple") || lower.includes("itunes")) return "Apple";
  if (lower.includes("google play")) return "Google Play";
  if (lower.includes("steam")) return "Steam";
  if (lower.includes("playstation") || lower.includes("psn")) return "PlayStation";
  if (lower.includes("xbox")) return "Xbox";
  if (lower.includes("roblox")) return "Roblox";
  if (lower.includes("razer gold")) return "Razer Gold";
  if (lower.includes("riot")) return "Riot Games";
  if (lower.includes("netflix")) return "Netflix";
  return name || "Other";
}

export function classifyFazerProduct(kind: FazerKind, title: string): FazerCatalogClassification {
  const rawSubcategory = cleanSubcategory(title.split(" — ")[0] || title);
  const lowerTitle = title.toLowerCase();
  const isSoftware = (kind === "gift_card" || kind === "manual_service") && (
    lowerTitle.includes("adobe") ||
    lowerTitle.includes("microsoft windows") ||
    lowerTitle.includes("windows 10") ||
    lowerTitle.includes("windows 11") ||
    lowerTitle.includes("microsoft office") ||
    lowerTitle.includes("norton") ||
    lowerTitle.includes("kaspersky") ||
    lowerTitle.includes("antivirus") ||
    lowerTitle.includes("teamviewer")
  );
  const parent_category: FazerCatalogParent = kind === "game_key" || kind === "topup"
    ? "Games"
    : isSoftware
      ? "Software"
      : "Gift Cards";
  const subcategory = kind === "game_key" || kind === "topup"
    ? rawSubcategory
    : normalizeBrandSubcategory(rawSubcategory);
  return { parent_category, subcategory };
}

export function makeFazerSource(meta: Omit<FazerProductMeta, "fields"> & { fields?: FazerField[] }) {
  const fields = meta.fields || [];
  const path = [meta.kind, meta.categoryId, meta.offerId]
    .map((part) => encodeURIComponent(part))
    .join("/");
  const query = fields.length ? `?fields=${encodeURIComponent(JSON.stringify(fields))}` : "";
  return `${PREFIX}${path}${query}`;
}

export function parseFazerSource(sourceUrl?: string | null): FazerProductMeta | null {
  if (!sourceUrl || !sourceUrl.startsWith(PREFIX)) return null;

  try {
    const [path, query] = sourceUrl.slice(PREFIX.length).split("?", 2);
    const parts = path.split("/").map((part) => decodeURIComponent(part));
    const kind = parts[0] as FazerKind;
    if (!["game_key", "gift_card", "topup", "manual_service"].includes(kind)) return null;
    if (!parts[1] || !parts[2]) return null;

    const params = new URLSearchParams(query || "");
    let fields: FazerField[] = [];
    const rawFields = params.get("fields");
    if (rawFields) {
      const parsed = JSON.parse(rawFields);
      if (Array.isArray(parsed)) fields = parsed as FazerField[];
    }

    return { kind, categoryId: parts[1], offerId: parts[2], fields };
  } catch {
    return null;
  }
}

export function encodeFazerFields(fields?: Record<string, string> | null) {
  if (!fields || Object.keys(fields).length === 0) return null;
  return `FAZERCARDS_FIELDS:${encodeURIComponent(JSON.stringify(fields))}`;
}

export function decodeFazerFields(value?: string | null): Record<string, string> {
  if (!value || !value.startsWith("FAZERCARDS_FIELDS:")) return {};
  try {
    const parsed = JSON.parse(decodeURIComponent(value.slice("FAZERCARDS_FIELDS:".length)));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([key, item]) => [key, String(item ?? "").trim()])
    );
  } catch {
    return {};
  }
}

export function isFazerSource(sourceUrl?: string | null) {
  return Boolean(sourceUrl && sourceUrl.startsWith(PREFIX));
}

/**
 * Keep the last successfully synced provider catalog in Supabase visible even
 * when the provider API/trial is temporarily unavailable. Numeric stock is the
 * last known provider snapshot; null means the provider did not expose a count.
 */
export function isFazerProductVisible(
  sourceUrl?: string | null,
  voucherCodesOrStock?: string | number | null,
  providerStock?: number | null,
) {
  if (!isFazerSource(sourceUrl)) return true;
  if (typeof providerStock === "number") return providerStock > 0;
  if (providerStock === null) return true;
  if (typeof voucherCodesOrStock === "number") return voucherCodesOrStock > 0;
  return Boolean(voucherCodesOrStock && voucherCodesOrStock.trim());
}
