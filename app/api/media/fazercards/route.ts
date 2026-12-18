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

  const upstream = await fetch(imageUrl, {
    headers: { Accept: "image/avif,image/webp,image/jpeg,image/png,image/*" },
    next: { revalidate: 86400 },
  });
  if (!upstream.ok || !upstream.body) return new NextResponse(null, { status: 404 });

  const contentType = upstream.headers.get("content-type") || "image/webp";
  if (!contentType.startsWith("image/")) return new NextResponse(null, { status: 415 });

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
    },
  });
}
