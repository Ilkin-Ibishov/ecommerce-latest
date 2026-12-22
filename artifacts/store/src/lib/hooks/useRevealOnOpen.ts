import { useCallback, useRef } from "react";

/**
 * For a form that opens above a list: brings it into view when it opens, because the button that opened it may be
 * several screens further down (a phone's long card list). Spread `ref` on the form, call `reveal()` when opening.
 */
export function useRevealOnOpen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const reveal = useCallback(() => {
    // The form is in the page only after React commits the state set in the same click.
    requestAnimationFrame(() => ref.current?.scrollIntoView?.({ block: "start" }));
  }, []);
  return { ref, reveal };
}
