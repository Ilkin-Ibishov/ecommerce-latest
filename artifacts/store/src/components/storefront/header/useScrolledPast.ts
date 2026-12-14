import { useEffect, useState, type RefObject } from "react";

/**
 * True once `sentinelRef` (a 1 px element placed just above the sticky header) has left the
 * viewport, i.e. the page is scrolled and the header is stuck. One IntersectionObserver, no
 * scroll listener.
 */
export function useScrolledPast(sentinelRef: RefObject<HTMLElement | null>): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [sentinelRef]);
  return scrolled;
}
