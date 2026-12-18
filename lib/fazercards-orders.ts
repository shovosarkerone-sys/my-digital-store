import { createClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/email";
import { extractFazerDelivery, fazerPendingMarker } from "@/lib/fazercards";

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";

function getAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  return createClient(SUPABASE_URL, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;");
}

function trackingUrl(order: any) {
  return `https://inskeys.com/order?order_id=${encodeURIComponent(order.payment_id)}&email=${encodeURIComponent(order.user_email)}`;
}

/** Completes an Inskeys order only when FazerCards has supplied real delivery content. */
export async function completeFazerPendingOrder(providerOrderId: string, providerResult: any) {
  const deliveryContent = extractFazerDelivery(providerResult);
  if (!deliveryContent) return { matched: false, completed: false };

  const supabase = getAdminClient();
  const marker = fazerPendingMarker(providerOrderId);
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("*")
    .eq("delivery_content", marker)
    .maybeSingle();
  if (orderError) throw orderError;
  if (!order) return { matched: false, completed: false };

  const protectionExpiry = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from("orders")
    .update({
      payment_status: "completed",
      delivery_content: deliveryContent,
      protection_until: protectionExpiry,
    })
    .eq("id", order.id)
    .eq("delivery_content", marker)
    .select("id")
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return { matched: true, completed: false, alreadyCompleted: true };

  if (order.product_id) {
    const { data: product } = await supabase.from("products").select("id,sold_count").eq("id", order.product_id).maybeSingle();
    if (product) {
      await supabase.from("products").update({ sold_count: Number(product.sold_count || 0) + 1 }).eq("id", product.id);
    }
  }

  const safeTitle = escapeHtml(order.product_title || "Digital product");
  const safeDelivery = escapeHtml(deliveryContent);
  await sendEmail(
    order.user_email,
    `Your digital product is ready — ${order.product_title}`,
    `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0f172a"><h2 style="color:#0284c7">Inskeys</h2><h3>Automatic delivery completed</h3><p>Your payment for <strong>${safeTitle}</strong> is confirmed and the provider has delivered your order.</p><pre style="padding:16px;background:#f1f5f9;border-radius:8px;font-family:monospace;white-space:pre-wrap;word-break:break-all;color:#0f172a">${safeDelivery}</pre><p><a href="${trackingUrl(order)}" style="display:inline-block;padding:12px 18px;background:#0284c7;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">View Order &amp; Copy Delivery</a></p><p style="color:#64748b;font-size:12px">36-Hour Buyer Protection is active. Need help? Contact contact@inskeys.com.</p></div>`
  );

  return { matched: true, completed: true, orderId: order.id };
}
