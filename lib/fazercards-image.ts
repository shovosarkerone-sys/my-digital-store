const FAZER_IMAGE_HOSTS = new Set(["reseller.fazercards.com", "api.fzr.cards"]);

export function getCatalogImageUrl(value?: string | null) {
  if (!value) return null;
  if (value.startsWith("/api/media/fazercards?url=")) return value;

  try {
    const url = new URL(value);
    if (url.protocol === "https:" && FAZER_IMAGE_HOSTS.has(url.hostname)) {
      return `/api/media/fazercards?url=${encodeURIComponent(url.toString())}`;
    }
  } catch {
    // Keep non-URL values unchanged so manually uploaded images still work.
  }

  return value;
}
