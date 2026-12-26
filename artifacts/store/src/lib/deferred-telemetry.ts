export const TELEMETRY_LOAD_DELAY_MS = 3500;

/**
 * Defers heavy telemetry initialization until after `window` load + 3.5s
 * or the first post-load user interaction (`pointerdown` / `keydown`), whichever comes first.
 * Early errors and events stay queued in memory by `reportReactError` and `captureEvent`.
 */
export function scheduleDeferredTelemetry(start: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  let started = false;
  let timerId: number | undefined;

  const cleanup = () => {
    window.removeEventListener("pointerdown", onInteract, true);
    window.removeEventListener("keydown", onInteract, true);
    window.removeEventListener("load", onLoad);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      timerId = undefined;
    }
  };

  const trigger = () => {
    if (started) return;
    started = true;
    cleanup();
    start();
  };

  const onInteract = () => {
    if (document.readyState === "complete") {
      trigger();
    }
  };

  const onLoad = () => {
    if (started || timerId !== undefined) return;
    timerId = window.setTimeout(trigger, TELEMETRY_LOAD_DELAY_MS);
  };

  window.addEventListener("pointerdown", onInteract, { capture: true, passive: true });
  window.addEventListener("keydown", onInteract, { capture: true, passive: true });

  if (document.readyState === "complete") {
    onLoad();
  } else {
    window.addEventListener("load", onLoad, { once: true });
  }

  return cleanup;
}
