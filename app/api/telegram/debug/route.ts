import { NextResponse } from "next/server";
import { isValidAdminSession } from "@/lib/admin-session";

export async function GET(req: Request) {
  if (!isValidAdminSession(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(
    {
      status: "configured",
      telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ADMIN_CHAT_ID),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
