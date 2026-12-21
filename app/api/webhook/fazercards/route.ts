import { NextResponse } from "next/server";
import crypto from "crypto";
import { completeFazerPendingOrder } from "@/lib/fazercards-orders";
import { extractFazerDelivery, extractFazerOrderId } from "@/lib/fazercards";

export const dynamic = "force-dynamic";

function signatureMatches(rawBody: string, received: string | null, secret: string) {
  if (!received) return false;
  const normalized = received.trim().replace(/^sha256=/i, "");
  const digestHex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const digestBase64 = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
  return [digestHex, digestBase64].some((expected) => {
    const left = Buffer.from(normalized);
    const right = Buffer.from(expected);
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  });
}

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const secret = process.env.FAZERCARDS_WEBHOOK_SECRET;
    if (!secret) {
      console.error("FAZERCARDS_WEBHOOK_SECRET is not configured.");
      return NextResponse.json({ error: "Webhook authentication is not configured." }, { status: 503 });
    }
    const received = req.headers.get("x-fazercards-signature") || req.headers.get("x-webhook-signature") || req.headers.get("x-signature");
    if (!signatureMatches(rawBody, received, secret)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const providerOrderId = extractFazerOrderId(payload);
    if (!providerOrderId) return NextResponse.json({ ok: true, ignored: "missing_order_id" });

    const result = await completeFazerPendingOrder(providerOrderId, payload);
    return NextResponse.json({ ok: true, provider_order_id: providerOrderId, ...result, has_delivery: Boolean(extractFazerDelivery(payload)) });
  } catch (error: any) {
    console.error("FazerCards webhook processing failed:", error);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
