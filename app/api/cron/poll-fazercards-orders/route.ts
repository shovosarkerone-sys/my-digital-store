import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fazerOrderIdFromMarker, getFazerOrder } from "@/lib/fazercards";
import { completeFazerPendingOrder } from "@/lib/fazercards-orders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
    const supabase = createClient(SUPABASE_URL, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: pendingOrders, error } = await supabase
      .from("orders")
      .select("id,delivery_content")
      .like("delivery_content", "FAZERCARDS_ORDER_PENDING:%")
      .limit(25);
    if (error) throw error;

    let checked = 0;
    let delivered = 0;
    for (const order of pendingOrders || []) {
      const providerOrderId = fazerOrderIdFromMarker(order.delivery_content);
      if (!providerOrderId || providerOrderId === "unknown") continue;
      checked++;
      try {
        const providerResult = await getFazerOrder(providerOrderId);
        const result = await completeFazerPendingOrder(providerOrderId, providerResult);
        if (result.completed) delivered++;
      } catch (error) {
        console.error("FazerCards pending order check failed:", order.id, error);
      }
    }

    return NextResponse.json({ ok: true, pending: pendingOrders?.length || 0, checked, delivered });
  } catch (error: any) {
    console.error("FazerCards order polling failed:", error);
    return NextResponse.json({ ok: false, error: error.message || "Polling failed" }, { status: 500 });
  }
}
