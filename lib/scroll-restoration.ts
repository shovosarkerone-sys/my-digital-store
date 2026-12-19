"use client";

const SCROLL_KEY_PREFIX = "inskeys:scroll:";
const MAX_RESTORE_ATTEMPTS = 80;
const RESTORE_INTERVAL_MS = 50;

function getScrollKey() {
  return `${SCROLL_KEY_PREFIX}${window.location.pathname}${window.location.search}`;
}

export function rememberScrollPosition() {
  if (typeof window === "undefined") return;

  try {
    sessionStorage.setItem(
      getScrollKey(),
      JSON.stringify({ top: Math.max(0, Math.round(window.scrollY)), savedAt: Date.now() }),
    );
  } catch {
    // Storage can be unavailable in private browsing; normal navigation still works.
  }
}

/**
 * Restores a saved listing position after a product page is closed or the
 * browser Back button is used. The retry loop matters because infinite-scroll
 * pages may still be adding the rows that were below the fold.
 */
export function restoreScrollPosition() {
  if (typeof window === "undefined") return () => undefined;

  const key = getScrollKey();
  let target = 0;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return () => undefined;
    const parsed = JSON.parse(raw) as { top?: unknown };
    target = Number(parsed.top);
    if (!Number.isFinite(target) || target < 1) {
      sessionStorage.removeItem(key);
      return () => undefined;
    }
  } catch {
    return () => undefined;
  }

  const previousRestoration = window.history.scrollRestoration;
  window.history.scrollRestoration = "manual";
  let attempts = 0;
  let timer: number | undefined;
  let cancelled = false;

  const restore = () => {
    if (cancelled) return;
    window.scrollTo({ top: target, left: 0, behavior: "auto" });
    attempts += 1;

    if (Math.abs(window.scrollY - target) <= 2 || attempts >= MAX_RESTORE_ATTEMPTS) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // Ignore storage cleanup failures.
      }
      return;
    }

    timer = window.setTimeout(restore, RESTORE_INTERVAL_MS);
  };

  timer = window.setTimeout(restore, 60);

  return () => {
    cancelled = true;
    if (timer !== undefined) window.clearTimeout(timer);
    window.history.scrollRestoration = previousRestoration;
  };
}
