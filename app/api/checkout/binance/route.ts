import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { encodeFazerFields, parseFazerSource } from "@/lib/fazercards-source";
import {
  escapeTelegramHtml,
  getCheckoutBlock,
  getClientIp,
  isSafeTransactionId,
  isValidBuyerEmail,
  normalizeBuyerEmail,
} from "@/lib/checkout-security";

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";
const DEFAULT_USD_TO_BDT_RATE = 125;
const CHECKOUT_WINDOW_MS = 60 * 1000;
const CHECKOUT_MAX_REQUESTS = 8;
const checkoutAttempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request) {
  return getClientIp(req);
}

function allowedCheckout(key: string) {
  const now = Date.now();
  const current = checkoutAttempts.get(key);
  if (!current || current.resetAt <= now) {
    checkoutAttempts.set(key, { count: 1, resetAt: now + CHECKOUT_WINDOW_MS });
    return true;
  }
  if (current.count >= CHECKOUT_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

function getPaymentLabel(paymentMethod: string) {
  return paymentMethod === "bkash_manual" ? "bKash Send Money" : "Binance Pay";
}

export async function POST(req: Request) {
  try {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceRoleKey) {
      return NextResponse.json({ error: "Checkout is temporarily unavailable. Please contact support." }, { status: 500 });
    }

    const { productId, buyerEmail, transactionId, paymentMethod, buyerFields } = await req.json();
    const numericProductId = Number(productId);
    const email = normalizeBuyerEmail(buyerEmail);
    const txid = String(transactionId || "").trim();
    const method = paymentMethod === "bkash" ? "bkash_manual" : paymentMethod;

    if (!Number.isInteger(numericProductId) || numericProductId <= 0 || !isValidBuyerEmail(email) || !isSafeTransactionId(txid) || !["bkash_manual", "binance_pay"].includes(method)) {
      return NextResponse.json({ error: "Please provide a valid email, payment method and transaction ID." }, { status: 400 });
    }

    if (!allowedCheckout(`${clientKey(req)}:${email}`)) {
      return NextResponse.json({ error: "Too many checkout attempts. Please try again shortly." }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }

    const checkoutBlock = await getCheckoutBlock(req, email);
    if (checkoutBlock.blocked) {
      return NextResponse.json({ error: "This checkout request cannot be accepted. Please contact support." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const supabase = createClient(SUPABASE_URL, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: product, error: productError } = await supabase.from("products").select("*").eq("id", numericProductId).single();
    if (productError || !product) return NextResponse.json({ error: "Product not found." }, { status: 404 });

    if (product.seller_id) {
      const { data: seller } = await supabase.from("sellers").select("verification_status").eq("id", product.seller_id).maybeSingle();
      if (!seller || seller.verification_status !== "verified") {
        return NextResponse.json({ error: "This product is currently unavailable." }, { status: 404 });
      }
    }

    const fazerProduct = parseFazerSource(product.source_url);
    if (fazerProduct && typeof product.provider_stock === "number" && product.provider_stock <= 0) {
      return NextResponse.json({ error: "This product is currently out of stock." }, { status: 409 });
    }

    const hasActiveDiscount = product.discount_price && product.discount_price < product.price &&
      (!product.discount_until || new Date(product.discount_until).getTime() > Date.now());
    const amount = Number(hasActiveDiscount ? product.discount_price : product.price);
    if (!Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: "Invalid product price." }, { status: 400 });

    const orderId = `ORDER_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const fields = buyerFields && typeof buyerFields === "object" && !Array.isArray(buyerFields) ? buyerFields : {};
    const { error: insertError } = await supabase.from("orders").insert({
      user_email: email,
      product_id: product.id,
      product_title: product.title,
      amount,
      currency: "USD",
      payment_status: "pending",
      payment_provider: method,
      payment_id: orderId,
      transaction_id: txid,
      delivery_type: product.delivery_type || "auto",
      delivery_content: encodeFazerFields(fields) || "MANUAL_PAYMENT_PENDING",
    });
    if (insertError) {
      console.error("Manual payment order insert failed:", insertError);
      return NextResponse.json({ error: "We could not record your order. Please contact support before submitting again." }, { status: 500 });
    }

    const usdToBdtRate = Number(process.env.MANUAL_USD_TO_BDT_RATE || DEFAULT_USD_TO_BDT_RATE);
    const expectedBdt = Math.ceil(amount * (Number.isFinite(usdToBdtRate) && usdToBdtRate > 0 ? usdToBdtRate : DEFAULT_USD_TO_BDT_RATE));
    const paymentLabel = getPaymentLabel(method);
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chat = process.env.TELEGRAM_ADMIN_CHAT_ID || process.env.TELEGRAM_CHAT_ID;
    if (token && chat) {
      const safeTxid = escapeTelegramHtml(txid);
      const message = `🟡 <b>${escapeTelegramHtml(paymentLabel)} verification required</b>\n\n<b>Product:</b> ${escapeTelegramHtml(product.title)}\n<b>Amount:</b> $${amount.toFixed(2)} USD / ৳${expectedBdt.toLocaleString("en-BD")} BDT\n<b>Buyer:</b> ${escapeTelegramHtml(email)}\n<b>Order ID:</b> #${escapeTelegramHtml(orderId)}\n<b>Transaction ID:</b> <code>${safeTxid}</code>\n<b>Status:</b> Pending manual verification`;
      try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chat, text: message, parse_mode: "HTML" }),
        });
      } catch (notificationError) {
        console.error("Manual payment Telegram notification failed:", notificationError);
      }
    }

    return NextResponse.json({ success: true, orderId, paymentMethod: method, expectedBdt });
  } catch (error) {
    console.error("Manual payment checkout error:", error);
    return NextResponse.json({ error: "Could not submit the payment details. Please try again." }, { status: 500 });
  }
}
