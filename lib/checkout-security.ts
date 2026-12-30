import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://evhwesdmwinemzwnizaf.supabase.co";

const EMAIL_PATTERN = /^[^\s<>()[\]\\,;:"']+@[^\s<>()[\]\\,;:"']+\.[A-Za-z]{2,}$/;
// Manual payment references are opaque IDs, not URLs or free-form messages.
// Keeping the character set strict prevents links, HTML and social-engineering
// text from being forwarded into the admin verification flow.
const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9._-]{5,180}$/;

export function getClientIp(req: Request) {
  const candidate =
    req.headers.get("x-vercel-forwarded-for") ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for") ||
    "unknown";

  return candidate.split(",")[0].trim().slice(0, 128) || "unknown";
}

export function normalizeBuyerEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

export function isValidBuyerEmail(email: string) {
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}

export function isSafeTransactionId(transactionId: string) {
  return TRANSACTION_ID_PATTERN.test(transactionId);
}

type CheckoutBlock = {
  kind: string;
  value: string;
  reason: string | null;
  expires_at: string | null;
};

export async function getCheckoutBlock(req: Request, email: string) {
  const ip = getClientIp(req);
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!serviceRoleKey) return { blocked: false, ip, reason: "" };

  const values = [ip, email].filter((value) => value && value !== "unknown");
  if (!values.length) return { blocked: false, ip, reason: "" };

  try {
    const supabase = createClient(SUPABASE_URL, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await supabase
      .from("checkout_blocks")
      .select("kind,value,reason,expires_at")
      .in("kind", ["ip", "email"])
      .in("value", values);

    if (error) {
      // A security-table outage must not prevent legitimate customers from
      // checking out. The endpoint still keeps its normal validation and rate
      // limit in place.
      console.error("Checkout block lookup failed:", error);
      return { blocked: false, ip, reason: "" };
    }

    const activeBlock = (data as CheckoutBlock[] | null)?.find((block) => {
      return !block.expires_at || new Date(block.expires_at).getTime() > Date.now();
    });

    return {
      blocked: Boolean(activeBlock),
      ip,
      reason: activeBlock?.reason || "",
    };
  } catch (error) {
    console.error("Checkout block lookup failed:", error);
    return { blocked: false, ip, reason: "" };
  }
}

export function escapeTelegramHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
