import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const COOKIE_NAME = "__Host-admin_session";
// Keep the admin console usable across normal workdays while still requiring
// periodic re-authentication. Active admin requests refresh the cookie.
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SESSION_REFRESH_AFTER_SECONDS = 24 * 60 * 60;

function signingSecret() {
  return process.env.ADMIN_API_SECRET || "";
}

function signature(timestamp: string, nonce: string) {
  const secret = signingSecret();
  if (!secret) return "";
  return createHmac("sha256", secret)
    .update("admin-session:" + timestamp + ":" + nonce)
    .digest("hex");
}

function cookieOptions(maxAge = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

function readSessionToken(req: Request) {
  const cookieHeader = req.headers.get("cookie") || "";
  const prefix = COOKIE_NAME + "=";
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

function isValidToken(token: string | undefined) {
  if (!token) return false;

  const [timestamp, nonce, supplied] = token.split(".");
  if (!timestamp || !nonce || !supplied || !/^\\d+$/.test(timestamp) || !/^[a-f0-9]{36}$/.test(nonce)) {
    return false;
  }

  const issuedAt = Number(timestamp);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + 60 || now - issuedAt > SESSION_TTL_SECONDS) {
    return false;
  }

  const expected = signature(timestamp, nonce);
  if (!expected || supplied.length !== expected.length || !/^[a-f0-9]+$/.test(supplied)) {
    return false;
  }

  return timingSafeEqual(Buffer.from(supplied, "utf8"), Buffer.from(expected, "utf8"));
}

export function createAdminSessionToken() {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = randomBytes(18).toString("hex");
  const signed = signature(timestamp, nonce);
  return signed ? timestamp + "." + nonce + "." + signed : "";
}

export function isValidAdminSession(req: Request) {
  return isValidToken(readSessionToken(req));
}

export function setAdminSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(ADMIN_SESSION_COOKIE, token, cookieOptions());
  return response;
}

export function clearAdminSessionCookie(response: NextResponse) {
  response.cookies.set(ADMIN_SESSION_COOKIE, "", cookieOptions(0));
  return response;
}

export function refreshAdminSession(req: Request, response: NextResponse) {
  const token = readSessionToken(req);
  if (!isValidToken(token)) return response;

  const issuedAt = Number(token!.split(".")[0]);
  const now = Math.floor(Date.now() / 1000);
  if (now - issuedAt >= SESSION_REFRESH_AFTER_SECONDS) {
    setAdminSessionCookie(response, createAdminSessionToken());
  }
  return response;
}

export const ADMIN_SESSION_COOKIE = COOKIE_NAME;
export const ADMIN_SESSION_TTL = SESSION_TTL_SECONDS;
