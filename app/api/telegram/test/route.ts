import { NextResponse } from "next/server";
import { sendTelegramAlert } from "@/lib/telegram";

const TEST_WINDOW_MS = 60 * 1000;
const TEST_MAX_REQUESTS = 5;
const testAttempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request) {
  return (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "unknown")
    .split(",")[0].trim().slice(0, 128);
}

function allowedTest(key: string) {
  const now = Date.now();
  const current = testAttempts.get(key);
  if (!current || current.resetAt <= now) {
    testAttempts.set(key, { count: 1, resetAt: now + TEST_WINDOW_MS });
    return true;
  }
  if (current.count >= TEST_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

export async function POST(req: Request) {
  try {
    if (!allowedTest(clientKey(req))) {
      return NextResponse.json({ error: "Too many test requests. Please try again shortly." }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
    const { chatId, userName } = await req.json();
    const normalizedChatId = String(chatId || "").trim();
    const safeUserName = String(userName || "User").trim().slice(0, 100);
    if (!/^-?\d{1,20}$/.test(normalizedChatId)) {
      return NextResponse.json({ error: "A valid Telegram chat ID is required." }, { status: 400 });
    }

    const message = `✅ <b>Hello ${safeUserName}!</b>\nYour Telegram is successfully connected to <b>Inskeys</b>. You will now receive instant notifications here.`;
    
    await sendTelegramAlert(message, normalizedChatId);

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "Failed to send test message" }, { status: 500 });
  }
}