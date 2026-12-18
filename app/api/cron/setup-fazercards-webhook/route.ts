import crypto from "crypto";
import { NextResponse } from "next/server";
import { fazerApi } from "@/lib/fazercards";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request) {
  const configured = process.env.FAZERCARDS_SETUP_TOKEN;
  if (!configured) return false;
  const supplied = new URL(request.url).searchParams.get("token") || request.headers.get("x-fazercards-setup-token");
  if (!supplied) return false;
  const left = Buffer.from(supplied);
  const right = Buffer.from(configured);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await fazerApi<any>("/api/v2/account/webhook", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://inskeys.com/api/webhook/fazercards",
        enabled: true,
      }),
    });
    const result = await fazerApi<any>("/api/v2/account/webhook");
    return NextResponse.json({ ok: true, result });
  } catch (error: any) {
    console.error("FazerCards webhook setup failed:", error);
    return NextResponse.json({ ok: false, error: error?.message || "Webhook setup failed" }, { status: 502 });
  }
}
