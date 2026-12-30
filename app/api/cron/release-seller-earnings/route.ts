import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    return NextResponse.json({ error: "Supabase service key is not configured." }, { status: 500 });
  }

  const supabase = createClient(SUPABASE_URL, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await supabase.rpc("release_mature_seller_earnings");
  if (error) {
    console.error("Seller earnings release failed:", error);
    return NextResponse.json({ error: "Could not release mature seller earnings." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, released: Number(data || 0) });
}
