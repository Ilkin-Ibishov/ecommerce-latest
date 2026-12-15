import { useLayoutEffect } from "react";

let activeScopes = 0;

/**
 * Turns on the "D" design tokens (`.theme-d` in index.css) for the shop window, the shop admin,
 * and setup screens. The class goes on <body> rather than a wrapper div so that dialogs, popovers
 * and toasts that Radix portals into <body> get the same look. Uses useLayoutEffect + ref-counting
 * so there is no first-frame legacy flash and overlapping scopes do not strip the class early.
 */
export function DesignScope() {
  useLayoutEffect(() => {
    activeScopes += 1;
    document.body.classList.add("theme-d");
    return () => {
      activeScopes = Math.max(0, activeScopes - 1);
      if (activeScopes === 0) document.body.classList.remove("theme-d");
    };
  }, []);
  return null;
}
