import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isValidAdminSession, refreshAdminSession } from "@/lib/admin-session";
import { sendEmail } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";
const NO_STORE = { "Cache-Control": "no-store" };

function getAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  return createClient(SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function authorized(req: Request) {
  return isValidAdminSession(req);
}

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function numberOrNull(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

function productPayload(body: Record<string, unknown>) {
  const title = text(body.title, 240);
  const category = text(body.category, 160);
  if (!title || !category) throw new Error("Title and category are required.");

  const price = numberOrNull(body.price);
  if (price === null || price < 0) throw new Error("A valid price is required.");

  const discountPrice = numberOrNull(body.discount_price);
  const discountUntil = body.discount_until ? text(body.discount_until, 80) : null;
  return {
    title,
    category,
    price,
    discount_price: discountPrice,
    discount_until: discountUntil,
    image_url: text(body.image_url, 2000) || null,
    description: text(body.description, 20000),
    seller_name: "Official Store",
  };
}

export async function GET(req: Request) {
  if (!authorized(req)) return json({ error: "Unauthorized" }, 401);

  try {
    const resource = new URL(req.url).searchParams.get("resource");
    const supabase = getAdminClient();

    if (resource === "categories") {
      const { data, error } = await supabase.from("categories").select("*").order("name");
      if (error) throw error;
      return refreshAdminSession(req, json({ categories: data || [] }));
    }
    if (resource === "products") {
      const { data, error } = await supabase.from("products").select("*").order("id", { ascending: false });
      if (error) throw error;
      return refreshAdminSession(req, json({ products: data || [] }));
    }
    if (resource === "sellers") {
      const { data, error } = await supabase.from("sellers").select("*").order("id", { ascending: false });
      if (error) throw error;
      const sellers = await Promise.all((data || []).map(async (seller) => {
        const result = { ...seller } as Record<string, unknown>;
        for (const field of ["document_url", "document_front_url", "document_back_url"]) {
          const value = result[field];
          if (typeof value === "string" && value && !value.startsWith("http")) {
            const { data: signed } = await supabase.storage.from("kyc-documents").createSignedUrl(value, 600);
            result[field] = signed?.signedUrl || null;
          }
        }
        return result;
      }));
      return refreshAdminSession(req, json({ sellers }));
    }
    if (resource === "tickets") {
      const { data, error } = await supabase.from("support_tickets").select("*").order("id", { ascending: false });
      if (error) throw error;
      const ticketIds = (data || []).map((ticket) => ticket.id);
      const { data: messages, error: messagesError } = ticketIds.length
        ? await supabase.from("support_messages").select("*").in("ticket_id", ticketIds).order("created_at", { ascending: true })
        : { data: [], error: null };
      if (messagesError) throw messagesError;
      const messagesByTicket = new Map<number, unknown[]>();
      for (const message of messages || []) {
        const existing = messagesByTicket.get(message.ticket_id) || [];
        existing.push(message);
        messagesByTicket.set(message.ticket_id, existing);
      }
      const tickets = (data || []).map((ticket) => ({
        ...ticket,
        messages: messagesByTicket.get(ticket.id) || [],
      }));
      return refreshAdminSession(req, json({ tickets }));
    }
    if (resource === "earnings") {
      const { error: releaseError } = await supabase.rpc("release_mature_seller_earnings");
      if (releaseError) console.error("Seller earnings release failed:", releaseError);
      const [{ data: sellers, error: sellersError }, { data: earnings, error: earningsError }] = await Promise.all([
        supabase.from("sellers").select("id,shop_name,verification_status,total_sales,balance,hold_balance").order("shop_name"),
        supabase.from("seller_earnings").select("id,seller_id,order_id,gross_amount,platform_fee,net_amount,currency,status,hold_until,created_at,available_at").order("created_at", { ascending: false }).limit(200),
      ]);
      if (sellersError) throw sellersError;
      if (earningsError) throw earningsError;
      return refreshAdminSession(req, json({ sellers: sellers || [], earnings: earnings || [] }));
    }
    if (resource === "banned_users") {
      const { data, error } = await supabase.from("banned_users").select("*");
      if (error) throw error;
      return refreshAdminSession(req, json({ bannedUsers: data || [] }));
    }

    return json({ error: "Unknown admin resource." }, 400);
  } catch (error) {
    console.error("Admin portal read failed:", error);
    return json({ error: "Could not load admin data." }, 500);
  }
}

export async function POST(req: Request) {
  if (!authorized(req)) return json({ error: "Unauthorized" }, 401);

  try {
    const body = await req.json() as Record<string, unknown>;
    const action = text(body.action, 64);
    const supabase = getAdminClient();

    if (action === "ban_user") {
      const userId = text(body.userId, 80);
      const userEmail = text(body.userEmail, 320);
      if (!userId) return json({ error: "User ID is required." }, 400);
      const { error } = await supabase.from("banned_users").upsert({
        user_id: userId,
        user_email: userEmail,
        locked_by: "Admin",
      });
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "unban_user") {
      const userId = text(body.userId, 80);
      if (!userId) return json({ error: "User ID is required." }, 400);
      const { error } = await supabase.from("banned_users").delete().eq("user_id", userId);
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "update_ticket") {
      const ticketId = Number(body.ticketId);
      const status = text(body.status, 40);
      if (!Number.isInteger(ticketId) || !["open", "in_progress", "resolved"].includes(status)) {
        return json({ error: "Invalid ticket update." }, 400);
      }
      const { error } = await supabase.from("support_tickets").update({ status }).eq("id", ticketId);
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "reply_ticket") {
      const ticketId = Number(body.ticketId);
      const message = text(body.message, 10000);
      if (!Number.isInteger(ticketId) || ticketId <= 0 || message.length < 1) {
        return json({ error: "A ticket and reply message are required." }, 400);
      }

      const { data: ticket, error: ticketError } = await supabase
        .from("support_tickets")
        .select("id,user_email,user_name,status")
        .eq("id", ticketId)
        .maybeSingle();
      if (ticketError) throw ticketError;
      if (!ticket) return json({ error: "Ticket not found." }, 404);

      const { error: messageError } = await supabase.from("support_messages").insert({
        ticket_id: ticketId,
        sender_id: null,
        sender_type: "admin",
        sender_name: "Inskeys Support",
        message,
      });
      if (messageError) throw messageError;

      const { error: ticketUpdateError } = await supabase.from("support_tickets").update({
        admin_reply: message,
        status: ticket.status === "resolved" ? "in_progress" : ticket.status,
      }).eq("id", ticketId);
      if (ticketUpdateError) throw ticketUpdateError;

      if (typeof ticket.user_email === "string" && ticket.user_email.includes("@")) {
        try {
          await sendEmail(
            ticket.user_email,
            `Inskeys Support Reply — Ticket #${ticketId}`,
            `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0f172a"><h2 style="color:#0284c7">Inskeys Support</h2><p>Hello ${escapeHtml(ticket.user_name || "Customer")},</p><p>Our support team replied to ticket <strong>#${ticketId}</strong>:</p><div style="padding:14px;background:#f1f5f9;border-radius:8px;white-space:pre-wrap">${escapeHtml(message)}</div><p>Please sign in to your Inskeys dashboard to continue the conversation.</p></div>`
          );
        } catch (emailError) {
          console.error("Support reply email failed:", emailError);
        }
      }

      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "update_seller") {
      const sellerId = text(body.sellerId, 80);
      const status = text(body.status, 20);
      if (!sellerId || !["verified", "rejected"].includes(status)) {
        return json({ error: "Invalid seller update." }, 400);
      }
      const { error } = await supabase.from("sellers").update({ verification_status: status }).eq("id", sellerId);
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "save_product") {
      const productId = Number(body.productId);
      const payload = productPayload(body);
      if (Number.isInteger(productId) && productId > 0) {
        const { data, error } = await supabase.from("products").update(payload).eq("id", productId).select().single();
        if (error) throw error;
        return refreshAdminSession(req, json({ product: data }));
      }
      const { data, error } = await supabase.from("products").insert({
        ...payload,
        delivery_type: "auto",
        voucher_codes: "",
        views: 0,
        sold_count: 0,
      }).select().single();
      if (error) throw error;
      return refreshAdminSession(req, json({ product: data }));
    }

    if (action === "save_product_delivery") {
      const productId = Number(body.productId);
      const deliveryType = text(body.deliveryType, 20);
      if (!Number.isInteger(productId) || !["auto", "manual"].includes(deliveryType)) {
        return json({ error: "Invalid product delivery settings." }, 400);
      }
      const { error } = await supabase.from("products").update({
        delivery_type: deliveryType,
        voucher_codes: deliveryType === "auto" ? text(body.voucherCodes, 100000) : null,
      }).eq("id", productId);
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "delete_product") {
      const productId = Number(body.productId);
      if (!Number.isInteger(productId) || productId <= 0) return json({ error: "Invalid product ID." }, 400);
      const { error } = await supabase.from("products").delete().eq("id", productId);
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    if (action === "save_category") {
      const categoryId = Number(body.categoryId);
      const name = text(body.name, 160);
      if (!name) return json({ error: "Category name is required." }, 400);
      const payload = {
        name,
        image_url: text(body.imageUrl, 2000) || null,
        image_override: Boolean(body.imageOverride),
      };
      let category;
      if (Number.isInteger(categoryId) && categoryId > 0) {
        const { data, error } = await supabase.from("categories").update(payload).eq("id", categoryId).select().single();
        if (error) throw error;
        category = data;
      } else {
        const { data, error } = await supabase.from("categories").insert(payload).select().single();
        if (error) throw error;
        category = data;
      }
      return refreshAdminSession(req, json({ success: true, category }));
    }

    if (action === "delete_category") {
      const categoryId = Number(body.categoryId);
      if (!Number.isInteger(categoryId) || categoryId <= 0) return json({ error: "Invalid category ID." }, 400);
      const { error } = await supabase.from("categories").delete().eq("id", categoryId);
      if (error) throw error;
      return refreshAdminSession(req, json({ success: true }));
    }

    return json({ error: "Unknown admin action." }, 400);
  } catch (error) {
    console.error("Admin portal write failed:", error);
    return json({ error: "Could not complete the admin action." }, 500);
  }
}
