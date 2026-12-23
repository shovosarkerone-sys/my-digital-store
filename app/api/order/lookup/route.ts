import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
export const runtime = "nodejs";

const LOOKUP_WINDOW_MS = 5 * 60 * 1000;
const LOOKUP_MAX_REQUESTS = 10;
const lookupAttempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request) {
  return (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "unknown")
    .split(",")[0]
    .trim()
    .slice(0, 128);
}

function allowedLookup(key: string) {
  const now = Date.now();
  const current = lookupAttempts.get(key);
  if (!current || current.resetAt <= now) {
    lookupAttempts.set(key, { count: 1, resetAt: now + LOOKUP_WINDOW_MS });
    return true;
  }
  if (current.count >= LOOKUP_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}
export async function POST(req: Request) {
  try {
    if (!allowedLookup(clientKey(req))) {
      return NextResponse.json({ error: "Too many lookup attempts. Please try again later." }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }

    const { orderId, email } = await req.json();
    const paymentId = String(orderId || "").trim();
    const buyerEmail = String(email || "").trim().toLowerCase();
    if (!paymentId || !buyerEmail.includes("@") || paymentId.length > 120) return NextResponse.json({ error: "Enter a valid order reference and purchase email." }, { status: 400 });
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) return NextResponse.json({ error: "Order lookup is temporarily unavailable." }, { status: 500 });
    const supabase = createClient("https://evhwesdmwinemzwnizaf.supabase.co", key, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await supabase.from("orders").select("payment_id,user_email,product_title,amount,currency,payment_status,payment_rejection_reason,delivery_type,delivery_content,created_at").eq("payment_id", paymentId).ilike("user_email", buyerEmail).maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "No order matched that reference and email." }, { status: 404 });
    return NextResponse.json({ order: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Guest order lookup failed:", error);
    return NextResponse.json({ error: "Could not look up this order. Please try again." }, { status: 500 });
  }
}