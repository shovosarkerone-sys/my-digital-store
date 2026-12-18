export type FazerKind = "game_key" | "gift_card" | "topup" | "manual_service";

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

export function isFazerProductVisible(sourceUrl?: string | null, voucherCodes?: string | null) {
  return !isFazerSource(sourceUrl) || Boolean(voucherCodes && voucherCodes.trim());
}
