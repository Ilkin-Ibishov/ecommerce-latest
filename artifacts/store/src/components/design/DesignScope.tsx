import { useEffect } from "react";

/**
 * Turns on the "D" design tokens (`.theme-d` in index.css) for the shop window and the
 * shop admin. The class goes on <body> rather than a wrapper div so that dialogs, popovers
 * and toasts that Radix portals into <body> get the same look. Platform pages never mount
 * this component, so they keep their old look (owner decision 2026-12-14).
 */
export function DesignScope() {
  useEffect(() => {
    const body = document.body;
    body.classList.add("theme-d");
    return () => body.classList.remove("theme-d");
  }, []);
  return null;
}
