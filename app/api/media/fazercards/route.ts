import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_HOSTS = new Set(["reseller.fazercards.com", "api.fzr.cards"]);

export async function GET(request: Request) {
  const rawUrl = new URL(request.url).searchParams.get("url");
  if (!rawUrl) return NextResponse.json({ error: "Missing image URL" }, { status: 400 });

  let imageUrl: URL;
  try {
    imageUrl = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
  }

  if (imageUrl.protocol !== "https:" || !ALLOWED_HOSTS.has(imageUrl.hostname)) {
    return NextResponse.json({ error: "Image host is not allowed" }, { status: 403 });
  }

  try {
    const upstream = await fetch(imageUrl, {
      headers: { Accept: "image/avif,image/webp,image/jpeg,image/png,image/*" },
      cache: "force-cache",
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok || !upstream.body) return new NextResponse(null, { status: 404 });

    const contentType = upstream.headers.get("content-type") || "image/webp";
    if (!contentType.startsWith("image/")) return new NextResponse(null, { status: 415 });

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    // A slow provider image must fail fast so the product card can show its
    // fallback artwork instead of remaining in a browser loading state.
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  }
}
