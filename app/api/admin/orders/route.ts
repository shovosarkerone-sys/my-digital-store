import { after, NextResponse } from "next/server";
import { isValidAdminSession, refreshAdminSession } from "@/lib/admin-session";
import { createClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/email";
import { decodeFazerFields, parseFazerSource } from "@/lib/fazercards-source";
import { extractFazerDelivery, extractFazerOrderId, fazerPendingMarker, placeFazerOrder } from "@/lib/fazercards";
import { isSafeTransactionId } from "@/lib/checkout-security";

const MANUAL_FULFILLMENT_PENDING = "MANUAL_FULFILLMENT_PENDING";
const PROVIDER_STOCK_MARKER = "FAZERCARDS_STOCK_AVAILABLE";
const MANUAL_PAYMENT_PROVIDERS = ["binance_pay", "bkash_manual"];

function getAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  return createClient("https://evhwesdmwinemzwnizaf.supabase.co", key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function authorized(req: Request) {
  return isValidAdminSession(req);
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function trackingUrl(order: any) {
  return `https://inskeys.com/order?order_id=${encodeURIComponent(order.payment_id)}&email=${encodeURIComponent(order.user_email)}`;
}

function paymentLabel(paymentProvider: string) {
  if (paymentProvider === "bkash_manual") return "bKash Send Money";
  if (paymentProvider === "binance_pay") return "Binance Pay";
  return paymentProvider || "Manual payment";
}

function realVoucherCodes(value?: string | null) {
  return String(value || "")
    .split("\n")
    .map((code) => code.trim())
    .filter((code) => Boolean(code) && code !== PROVIDER_STOCK_MARKER);
}

async function sendDeliveryEmail(order: any, deliveryContent: string, subject = `Your product key — ${order.product_title}`) {
  const url = trackingUrl(order);
  await sendEmail(order.user_email, subject,
    `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0f172a"><h2 style="color:#0284c7">Inskeys</h2><h3>Your digital delivery is ready</h3><p>Order reference: <strong>${escapeHtml(order.payment_id || String(order.id))}</strong></p><pre style="padding:16px;background:#f1f5f9;border-radius:8px;font-family:monospace;white-space:pre-wrap;word-break:break-all;color:#0f172a">${escapeHtml(deliveryContent)}</pre><p><a href="${url}" style="display:inline-block;padding:12px 18px;background:#0284c7;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">View Order &amp; Copy Delivery</a></p><p style="color:#64748b;font-size:12px">36-Hour Buyer Protection is active. Contact contact@inskeys.com for help.</p></div>`);
}

async function sendPaymentRejectionEmail(order: any, reason: string) {
  const url = trackingUrl(order);
  await sendEmail(order.user_email, `Payment rejected — ${order.product_title}`,
    `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0f172a"><h2 style="color:#0284c7">Inskeys</h2><h3 style="color:#dc2626">Payment could not be verified</h3><p>Order reference: <strong>${escapeHtml(order.payment_id || String(order.id))}</strong></p><p>Your payment was rejected because:</p><div style="padding:14px;background:#fff1f2;border:1px solid #fecdd3;border-radius:8px;color:#9f1239;white-space:pre-wrap">${escapeHtml(reason)}</div><p>Please submit the correct payment or contact support if you believe this was a mistake.</p><p><a href="${url}" style="display:inline-block;padding:12px 18px;background:#0284c7;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">View Order Status</a></p><p style="color:#64748b;font-size:12px">Contact contact@inskeys.com for help.</p></div>`);
}

async function sendTelegram(message: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: message }),
    });
  } catch (error) {
    console.error("Admin order Telegram notification failed:", error);
  }
}

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized. Please sign in to the Admin Console." }, { status: 401 });
  try {
    const supabase = getAdminClient();
    const { data, error } = await supabase.from("orders")
      .select("id,created_at,user_email,product_id,product_title,amount,currency,payment_status,payment_provider,payment_id,transaction_id,payment_reviewed_at,payment_rejection_reason,delivery_type,delivery_content,protection_until")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return refreshAdminSession(req, NextResponse.json(
      { orders: data || [] },
      { headers: { "Cache-Control": "no-store" } }
    ));
  } catch (error: any) {
    console.error("Admin orders fetch failed:", error);
    return NextResponse.json({ error: "Could not load orders." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized. Please sign in to the Admin Console." }, { status: 401 });
  try {
    const body = await req.json();
    const { orderId, action, deliveryContent, rejectionReason } = body;
    const paymentRejectionReason = String(rejectionReason || "").trim();
    const allowedActions = ["approve", "reject", "fulfill", "deliver", "reject_all_pending"];
    if (!allowedActions.includes(action)) {
      return NextResponse.json({ error: "Invalid order action." }, { status: 400 });
    }
    if (["reject", "reject_all_pending"].includes(action) && (paymentRejectionReason.length < 5 || paymentRejectionReason.length > 1000)) {
      return NextResponse.json({ error: "A rejection reason of 5–1000 characters is required." }, { status: 400 });
    }

    const supabase = getAdminClient();

    if (action === "reject_all_pending") {
      const { data: rejectedOrders, error: bulkRejectError } = await supabase.from("orders").update({
        payment_status: "failed",
        payment_reviewed_at: new Date().toISOString(),
        payment_rejection_reason: paymentRejectionReason,
      }).eq("payment_status", "pending").in("payment_provider", MANUAL_PAYMENT_PROVIDERS)
        .select("id,payment_id,user_email,product_title,transaction_id,payment_provider");
      if (bulkRejectError) throw bulkRejectError;

      const orders = rejectedOrders || [];
      after(async () => {
        const emailResults = await Promise.allSettled(
          orders.map((order) => sendPaymentRejectionEmail(order, paymentRejectionReason))
        );
        const failedEmailCount = emailResults.filter((result) => result.status === "rejected").length;
        if (failedEmailCount) {
          console.error(`Bulk payment rejection email failures: ${failedEmailCount}/${orders.length}`);
        }
        await sendTelegram(`❌ Bulk payment rejection completed
Rejected orders: ${orders.length}
Payment providers: bKash / Binance Pay
Reason: ${paymentRejectionReason}`);
      });

      return refreshAdminSession(req, NextResponse.json({
        success: true,
        status: "failed",
        rejectedCount: orders.length,
      }));
    }

    if (!Number.isInteger(Number(orderId))) {
      return NextResponse.json({ error: "A valid order is required." }, { status: 400 });
    }

    const { data: order, error: orderError } = await supabase.from("orders").select("*").eq("id", Number(orderId)).single();
    if (orderError || !order) return NextResponse.json({ error: "Order not found." }, { status: 404 });

    if (action === "deliver") {
      const content = String(deliveryContent || "").trim();
      if (order.payment_status !== "completed" || order.delivery_content !== MANUAL_FULFILLMENT_PENDING) {
        return NextResponse.json({ error: "This order is not waiting for a manual delivery." }, { status: 409 });
      }
      if (!content || content.length > 20000) return NextResponse.json({ error: "Enter valid delivery details." }, { status: 400 });

      const { data: updated, error: updateError } = await supabase.from("orders").update({ delivery_content: content })
        .eq("id", order.id).eq("delivery_content", MANUAL_FULFILLMENT_PENDING).select("id").maybeSingle();
      if (updateError) throw updateError;
      if (!updated) return NextResponse.json({ error: "This order was already delivered." }, { status: 409 });

      if (order.product_id) {
        const { data: product } = await supabase.from("products").select("id,sold_count").eq("id", order.product_id).maybeSingle();
        if (product) await supabase.from("products").update({ sold_count: Number(product.sold_count || 0) + 1 }).eq("id", product.id);
      }
      await sendDeliveryEmail(order, content);
      return refreshAdminSession(req, NextResponse.json({ success: true, status: "delivered" }));
    }

    if (action === "fulfill") {
      const deliveryType = order.delivery_type || "auto";
      const waiting = ["AUTO_DELIVERY_KEY_READY", "AUTO_DELIVERY_PENDING_STOCK", ""].includes(String(order.delivery_content || ""));
      if (order.payment_status !== "completed" || deliveryType !== "auto" || !waiting) {
        return NextResponse.json({ error: "This order is not waiting for an automatic delivery code." }, { status: 409 });
      }
      if (!order.product_id) return NextResponse.json({ error: "Product reference is missing for this order." }, { status: 409 });
      const { data: product, error: productError } = await supabase.from("products")
        .select("id,voucher_codes,sold_count,source_url").eq("id", order.product_id).single();
      if (productError || !product) return NextResponse.json({ error: "Product inventory could not be loaded." }, { status: 409 });
      if (parseFazerSource(product.source_url)) return NextResponse.json({ error: "This provider order must be completed through the provider or manual delivery." }, { status: 409 });
      const codes = realVoucherCodes(product.voucher_codes);
      if (!codes.length) return NextResponse.json({ error: "No voucher code is in stock. Add a real code to this product, then try again." }, { status: 409 });

      const { error: inventoryError } = await supabase.from("products").update({
        voucher_codes: codes.slice(1).join("\n"),
        sold_count: Number(product.sold_count || 0) + 1,
      }).eq("id", product.id);
      if (inventoryError) throw inventoryError;

      const delivery = codes[0];
      const { error: updateError } = await supabase.from("orders").update({ delivery_content: delivery }).eq("id", order.id);
      if (updateError) throw updateError;
      await sendDeliveryEmail(order, delivery);
      return refreshAdminSession(req, NextResponse.json({ success: true, status: "delivered" }));
    }

    if (!["binance_pay", "bkash_manual"].includes(order.payment_provider)) {
      return NextResponse.json({ error: "Only bKash and Binance Pay orders can be manually verified here." }, { status: 400 });
    }
    if (order.payment_status !== "pending") return NextResponse.json({ error: "This order has already been reviewed." }, { status: 409 });

    if (action === "approve" && !isSafeTransactionId(String(order.transaction_id || "").trim())) {
      return NextResponse.json({ error: "This transaction ID is invalid or contains a link. Reject it and ask the buyer to submit the actual payment reference." }, { status: 400 });
    }

    if (action === "reject") {
      const { data: rejected, error } = await supabase.from("orders").update({
        payment_status: "failed",
        payment_reviewed_at: new Date().toISOString(),
        payment_rejection_reason: paymentRejectionReason,
      }).eq("id", order.id).eq("payment_status", "pending").select("id").maybeSingle();
      if (error) throw error;
      if (!rejected) return NextResponse.json({ error: "This order is already being reviewed." }, { status: 409 });

      try {
        await sendPaymentRejectionEmail(order, paymentRejectionReason);
      } catch (emailError) {
        console.error("Payment rejection email failed:", emailError);
      }
      await sendTelegram(`❌ ${paymentLabel(order.payment_provider)} rejected
Order: ${order.payment_id}
Buyer: ${order.user_email}
Product: ${order.product_title}
Transaction: ${order.transaction_id || "—"}
Reason: ${paymentRejectionReason}`);
      return refreshAdminSession(req, NextResponse.json({ success: true, status: "failed" }));
    }

    const { data: claimed, error: claimError } = await supabase.from("orders")
      .update({ payment_status: "processing" })
      .eq("id", order.id).eq("payment_status", "pending").select("id").maybeSingle();
    if (claimError || !claimed) return NextResponse.json({ error: "This order is already being reviewed." }, { status: 409 });

    const deliveryType = order.delivery_type || "auto";
    let delivery = MANUAL_FULFILLMENT_PENDING;
    let deliveredAutomatically = false;
    let providerPending = false;
    let product: any = null;

    if (order.product_id) {
      const { data, error: productError } = await supabase.from("products")
        .select("id,voucher_codes,sold_count,source_url").eq("id", order.product_id).single();
      if (!productError) product = data;
    }

    if (deliveryType === "auto" && product) {
      const providerMeta = parseFazerSource(product.source_url);
      if (providerMeta && process.env.FAZERCARDS_ORDERING_ENABLED === "true") {
        try {
          const providerResult = await placeFazerOrder(product.source_url, decodeFazerFields(order.delivery_content), order.payment_id);
          const providerDelivery = extractFazerDelivery(providerResult);
          const providerOrderId = extractFazerOrderId(providerResult);
          if (providerDelivery) {
            delivery = providerDelivery;
            deliveredAutomatically = true;
          } else if (providerOrderId) {
            delivery = fazerPendingMarker(providerOrderId);
            providerPending = true;
          }
        } catch (providerError: any) {
          console.error("FazerCards manual-payment order placement failed:", providerError);
          await sendTelegram(`⚠️ Provider delivery failed\nOrder: ${order.payment_id}\nProduct: ${order.product_title}\nError: ${providerError?.message || "Unknown error"}\nAdmin manual delivery is required.`);
        }
      } else if (!providerMeta) {
        const codes = realVoucherCodes(product.voucher_codes);
        if (codes.length) {
          delivery = codes[0];
          deliveredAutomatically = true;
          const { error: inventoryError } = await supabase.from("products").update({
            voucher_codes: codes.slice(1).join("\n"),
            sold_count: Number(product.sold_count || 0) + 1,
          }).eq("id", product.id);
          if (inventoryError) throw inventoryError;
        }
      }
    }

    const { error: completeError } = await supabase.from("orders").update({
      payment_status: "completed",
      delivery_content: delivery,
      protection_until: new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString(),
      payment_reviewed_at: new Date().toISOString(),
    }).eq("id", order.id).eq("payment_status", "processing");
    if (completeError) throw completeError;

    if (deliveredAutomatically) {
      await sendDeliveryEmail(order, delivery);
    }

    const providerText = providerPending ? "provider processing" : deliveredAutomatically ? "automatic delivery completed" : "manual delivery required";
    await sendTelegram(`✅ ${paymentLabel(order.payment_provider)} manually verified after receipt check\nOrder: ${order.payment_id}\nBuyer: ${order.user_email}\nProduct: ${order.product_title}\nTransaction: ${order.transaction_id || "—"}\nDelivery: ${providerText}`);

    return refreshAdminSession(req, NextResponse.json({ success: true, status: "completed", delivery: providerPending ? "provider_pending" : deliveredAutomatically ? "delivered" : "manual_pending" }));
  } catch (error: any) {
    console.error("Admin order verification failed:", error);
    return NextResponse.json({ error: "Could not update this order." }, { status: 500 });
  }
}
