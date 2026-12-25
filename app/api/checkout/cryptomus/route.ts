import { NextResponse } from "next/server";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { encodeFazerFields, parseFazerSource } from "@/lib/fazercards-source";
import { getFazerBalance } from "@/lib/fazercards";
import {
  escapeTelegramHtml,
  getCheckoutBlock,
  getClientIp,
  isValidBuyerEmail,
  normalizeBuyerEmail,
} from "@/lib/checkout-security";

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

export async function POST(req: Request) {
  try {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceRoleKey) {
      return NextResponse.json(
        { error: "Server configuration is incomplete. Please contact support." },
        { status: 500 }
      );
    }
    const supabase = createClient(
      "https://evhwesdmwinemzwnizaf.supabase.co",
      serviceRoleKey,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { productId, buyerEmail, buyerFields } = await req.json();
    const numericProductId = Number(productId);
    const normalizedEmail = normalizeBuyerEmail(buyerEmail);
    if (!Number.isInteger(numericProductId) || numericProductId <= 0 || !isValidBuyerEmail(normalizedEmail)) {
      return NextResponse.json({ error: "Please provide a valid delivery email." }, { status: 400 });
    }

    if (!allowedCheckout(`${clientKey(req)}:${normalizedEmail}`)) {
      return NextResponse.json({ error: "Too many checkout attempts. Please try again shortly." }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }

    const checkoutBlock = await getCheckoutBlock(req, normalizedEmail);
    if (checkoutBlock.blocked) {
      return NextResponse.json({ error: "This checkout request cannot be accepted. Please contact support." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const merchantId = process.env.CRYPTOMUS_MERCHANT_ID;
    const apiKey = process.env.CRYPTOMUS_PAYMENT_KEY || process.env.CRYPTOMUS_API_KEY;

    if (!merchantId || !apiKey) {
      return NextResponse.json({ error: "Cryptomus keys are missing!" }, { status: 500 });
    }

    // ১. প্রোডাক্ট ডেটা সংগ্রহ
    const { data: product, error: prodError } = await supabase
      .from("products")
      .select("*")
      .eq("id", numericProductId)
      .single();

    if (prodError || !product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    if (product.seller_id) {
      const { data: seller } = await supabase.from("sellers").select("verification_status").eq("id", product.seller_id).maybeSingle();
      if (!seller || seller.verification_status !== "verified") {
        return NextResponse.json({ error: "This product is currently unavailable." }, { status: 404 });
      }
    }

    const fazerMeta = parseFazerSource(product.source_url);
    if (fazerMeta && process.env.FAZERCARDS_ORDERING_ENABLED !== "true") {
      return NextResponse.json({ error: "This provider catalog is being prepared. Ordering will open after provider balance setup." }, { status: 503 });
    }
    if (fazerMeta) {
      try {
        // Product prices include our markup, so requiring the retail price as
        // the available wallet balance is a conservative pre-payment guard.
        // It prevents taking a buyer's payment while the provider wallet is
        // empty or too low to place the wholesale order.
        const providerBalance = await getFazerBalance();
        if (providerBalance < Number(product.price)) {
          return NextResponse.json({ error: "Provider balance is temporarily insufficient for this product. Please try again later." }, { status: 503 });
        }
      } catch (balanceError) {
        console.error("FazerCards balance check failed:", balanceError);
        return NextResponse.json({ error: "Provider availability could not be verified. Please try again later." }, { status: 503 });
      }
    }
    const submittedFields = buyerFields && typeof buyerFields === "object" && !Array.isArray(buyerFields)
      ? Object.fromEntries(Object.entries(buyerFields).map(([key, value]) => [key, String(value ?? "").trim().slice(0, 300)]))
      : {};
    if (fazerMeta) {
      const missing = fazerMeta.fields
        .filter((field) => (field as any).required !== false)
        .filter((field) => !submittedFields[field.key]);
      if (missing.length) {
        return NextResponse.json({ error: `Please provide: ${missing.map((field) => field.label || field.key).join(", ")}.` }, { status: 400 });
      }
    }

    const finalAmount = product.discount_price && product.discount_price < product.price
        ? product.discount_price
        : product.price;

    const orderId = `ORDER_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://inskeys.com";

    // ২. Database এ অর্ডার সেভ করা
    const { error: orderInsertError } = await supabase.from("orders").insert({
      user_email: normalizedEmail,
      product_id: product.id,
      product_title: product.title,
      amount: finalAmount,
      currency: "USD",
      payment_status: "pending",
      payment_provider: "cryptomus",
      payment_id: orderId,
      delivery_type: product.delivery_type || "auto",
      delivery_content: encodeFazerFields(submittedFields) || product.description || "Thank you for your purchase!",
    });

    if (orderInsertError) {
      console.error("Order record creation failed:", orderInsertError);
      return NextResponse.json(
        { error: "We could not save your order. Please try again or contact support." },
        { status: 500 }
      );
    }

    // ৩. Cryptomus কে যে তথ্যগুলো পাঠাবো
    const payload = {
      amount: Number(finalAmount).toFixed(2),
      currency: "USD",
      order_id: orderId,
      url_callback: `${siteUrl}/api/webhook/cryptomus`,
      url_return: `${siteUrl}/order/success?order_id=${orderId}`,
    };

    // ৪. তথ্যের উপর ভিত্তি করে সিগনেচার তৈরি করা (একদম Cryptomus এর নিয়ম অনুযায়ী)
    const payloadJson = JSON.stringify(payload);
    const base64Payload = Buffer.from(payloadJson).toString("base64");
    const sign = crypto.createHash("md5").update(base64Payload + apiKey).digest("hex");

    // ৫. সার্ভারে রিকোয়েস্ট পাঠানো
    const res = await fetch("https://api.cryptomus.com/v1/payment", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        merchant: merchantId,
        sign: sign,
      },
      body: payloadJson, 
    });

    const data = await res.json();
    console.log("Cryptomus Response:", data);

    if (data.state === 0 && data.result?.url) {
      
      // --- 🚀 টেলিগ্রাম নোটিফিকেশন শুরু ---
      try {
        const token = process.env.TELEGRAM_BOT_TOKEN;
        const chat = process.env.TELEGRAM_ADMIN_CHAT_ID;
        if (token && chat) {
          const telegramText = `🛒 <b>You have a new sale order!</b>\n\n<b>Product:</b> ${escapeTelegramHtml(product.title)}\n<b>Price:</b> $${escapeTelegramHtml(finalAmount)}\n<b>Buyer Email:</b> ${escapeTelegramHtml(normalizedEmail)}\n<b>Order ID:</b> #${escapeTelegramHtml(orderId)}\n<b>Status:</b> Redirected to Cryptomus`;
          
          await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
              chat_id: chat, 
              text: telegramText, 
              parse_mode: "HTML" 
            })
          });
        }
      } catch (telegramErr) {
        console.error("Telegram notification failed:", telegramErr);
      }
      // --- 🚀 টেলিগ্রাম নোটিফিকেশন শেষ ---

      return NextResponse.json({ checkoutUrl: data.result.url, orderId });
    } else {
      await supabase.from("orders").update({ payment_status: "failed" }).eq("payment_id", orderId);
      return NextResponse.json({ error: data.message || "Payment Failed" }, { status: 500 });
    }
  } catch (err: any) {
    console.error("Checkout route error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
