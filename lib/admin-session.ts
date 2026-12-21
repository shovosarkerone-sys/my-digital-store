import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "__Host-admin_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;

function signingSecret() {
  return process.env.ADMIN_API_SECRET || "";
}

function signature(timestamp: string, nonce: string) {
  const secret = signingSecret();
  if (!secret) return "";
  return createHmac("sha256", secret)
    .update(`admin-session:${timestamp}:${nonce}`)
    .digest("hex");
}

export function createAdminSessionToken() {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = randomBytes(18).toString("hex");
  return `${timestamp}.${nonce}.${signature(timestamp, nonce)}`;
}

export function isValidAdminSession(req: Request) {
  const cookieHeader = req.headers.get("cookie") || "";
  const token = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);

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

export const ADMIN_SESSION_COOKIE = COOKIE_NAME;
export const ADMIN_SESSION_TTL = SESSION_TTL_SECONDS;
