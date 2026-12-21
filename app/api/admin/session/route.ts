import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL,
  createAdminSessionToken,
} from "@/lib/admin-session";

export const runtime = "nodejs";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const attempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(req: Request) {
  return (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "unknown")
    .split(",")[0]
    .trim()
    .slice(0, 128);
}

function checkRateLimit(key: string) {
  const now = Date.now();
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    const next = { count: 1, resetAt: now + WINDOW_MS };
    attempts.set(key, next);
    return { allowed: true, retryAfter: 0 };
  }
  current.count += 1;
  if (current.count > MAX_ATTEMPTS) {
    return { allowed: false, retryAfter: Math.ceil((current.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfter: 0 };
}

function passwordsMatch(supplied: string, expected: string) {
  const suppliedHash = createHash("sha256").update(supplied).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(suppliedHash, expectedHash);
}

function responseHeaders() {
  return { "Cache-Control": "no-store" };
}

export async function POST(req: Request) {
  const key = clientKey(req);
  const limit = checkRateLimit(key);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please try again later." },
      { status: 429, headers: { ...responseHeaders(), "Retry-After": String(limit.retryAfter) } }
    );
  }

  try {
    const expectedPassword = process.env.ADMIN_PASSWORD;
    if (!expectedPassword) {
      console.error("ADMIN_PASSWORD is not configured.");
      return NextResponse.json({ error: "Admin login is not configured." }, { status: 503, headers: responseHeaders() });
    }

    const body = await req.json();
    const password = typeof body?.password === "string" ? body.password : "";
    if (!password || password.length > 256 || !passwordsMatch(password, expectedPassword)) {
      return NextResponse.json({ error: "Invalid admin password." }, { status: 401, headers: responseHeaders() });
    }

    attempts.delete(key);
    const token = createAdminSessionToken();
    if (!token || token.split(".").length !== 3) {
      return NextResponse.json({ error: "Admin session signing is not configured." }, { status: 500, headers: responseHeaders() });
    }

    const response = NextResponse.json({ success: true }, { headers: responseHeaders() });
    response.cookies.set(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: ADMIN_SESSION_TTL,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Could not create admin session." }, { status: 400, headers: responseHeaders() });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true }, { headers: responseHeaders() });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
