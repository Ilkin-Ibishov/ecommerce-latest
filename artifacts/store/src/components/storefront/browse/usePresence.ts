import { useEffect, useState } from "react";

/**
 * Keeps an overlay mounted while it animates out. `mounted` follows `open` at once when opening and
 * `ms` later when closing; `shown` turns on one frame after mount so a CSS transition can run.
 */
export function usePresence(open: boolean, ms = 260): { mounted: boolean; shown: boolean } {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => setShown(true)));
      return () => window.cancelAnimationFrame(frame);
    }
    setShown(false);
    const id = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(id);
  }, [open, ms]);

  return { mounted, shown };
}
