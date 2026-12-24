import { useSyncExternalStore } from "react";

// Below Tailwind's md breakpoint (768 px), the width where admin tables turn into phone rows.
const QUERY = "(max-width: 767px)";

const subscribe = (onChange: () => void) => {
  const list = typeof window !== "undefined" ? window.matchMedia?.(QUERY) : undefined;
  list?.addEventListener?.("change", onChange);
  return () => list?.removeEventListener?.("change", onChange);
};
const read = () => (typeof window !== "undefined" && window.matchMedia?.(QUERY).matches) || false;

/** True on a phone-width screen. Without matchMedia (tests, old browsers) it is false: the wide layout. */
export function usePhoneLayout(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
