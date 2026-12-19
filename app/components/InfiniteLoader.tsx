"use client";

import { useEffect, useRef } from "react";

export default function InfiniteLoader({
  loading,
  hasMore,
  onLoadMore,
}: {
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading) onLoadMore();
      },
      // Start the next request well before the user reaches the end. The
      // catalog remains unbounded from the user's perspective, while the
      // browser only keeps a manageable chunk in memory at a time.
      { rootMargin: "2200px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, onLoadMore]);

  if (!hasMore && !loading) {
    return <div className="pt-8 text-center text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">You reached the end of the catalog</div>;
  }

  return (
    <div ref={sentinelRef} className="flex min-h-8 items-center justify-center pt-4">
      {loading && (
        <div className="flex items-center gap-2 text-xs font-semibold text-sky-600 dark:text-sky-400">
          <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-sky-500 [animation-delay:-0.2s]" />
          <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-sky-500 [animation-delay:-0.1s]" />
          <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-sky-500" />
          Loading more products…
        </div>
      )}
    </div>
  );
}
