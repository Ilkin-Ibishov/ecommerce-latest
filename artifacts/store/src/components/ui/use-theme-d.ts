import { useSyncExternalStore } from "react"

/**
 * True while design D is on (`theme-d` on <body>, set by DesignScope for the shop window and
 * the shop admin). The base parts in this folder use it to pick their D classes, so platform
 * pages, which never get the class, keep their old look.
 *
 * Classes are chosen in JS rather than with a `[.theme-d_&]:` variant because a variant beats
 * any class a caller passes in `className`; picking the class set here keeps tailwind-merge in
 * charge, so a caller's `rounded-full` or `min-h-12` still wins.
 */
const listeners = new Set<() => void>()
let observer: MutationObserver | null = null

function read(): boolean {
  return typeof document !== "undefined" && document.body.classList.contains("theme-d")
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!observer && typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    observer = new MutationObserver(() => listeners.forEach((l) => l()))
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && observer) {
      observer.disconnect()
      observer = null
    }
  }
}

export function useThemeD(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}
