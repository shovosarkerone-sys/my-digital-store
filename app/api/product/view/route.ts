import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";
const VIEW_WINDOW_MS = 60 * 1000;
const VIEW_MAX_REQUESTS = 60;
const viewAttempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request) {
  return (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "unknown")
    .split(",")[0].trim().slice(0, 128);
}

function allowedView(key: string) {
  const now = Date.now();
  const current = viewAttempts.get(key);
  if (!current || current.resetAt <= now) {
    viewAttempts.set(key, { count: 1, resetAt: now + VIEW_WINDOW_MS });
    return true;
  }
  if (current.count >= VIEW_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

function response(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  try {
    if (!allowedView(clientKey(req))) {
      return response({ error: "Too many view requests. Please try again shortly." }, 429);
    }

    const body = await req.json();
    const productId = Number(body?.productId);
    if (!Number.isInteger(productId) || productId <= 0) {
      return response({ error: "Invalid product ID." }, 400);
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceRoleKey) return response({ error: "View counter is temporarily unavailable." }, 503);

    const db = createClient(SUPABASE_URL, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: product, error: readError } = await db
      .from("products")
      .select("views")
      .eq("id", productId)
      .maybeSingle();

    if (readError) throw readError;
    if (!product) return response({ error: "Product not found." }, 404);

    const { error: updateError } = await db
      .from("products")
      .update({ views: Math.max(0, Number(product.views || 0)) + 1 })
      .eq("id", productId);

    if (updateError) throw updateError;
    return response({ success: true });
  } catch (error) {
    console.error("Product view update failed:", error);
    return response({ error: "Could not update product views." }, 500);
  }
}
