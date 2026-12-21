import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { isChunkLoadError, markReactErrorHandled, tryChunkReloadOnce } from "@/lib/sentry";

/** Message of the error thrown when a lazy import gives no module and no reload can start (a chunk error). */
export const LAZY_NO_MODULE_MESSAGE = "Loading chunk failed: lazy import resolved without a module";

/** Never settles, so the Suspense fallback stays on screen while the page reloads to the new build. */
function untilReload<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

function isModule<T>(mod: unknown): mod is { default: T } {
  return typeof mod === "object" && mod !== null && "default" in mod;
}

/**
 * `React.lazy` that survives a deploy (#554). After a new build, an old tab asks for chunk files that no longer
 * exist. `main.tsx` then starts one guarded reload and prevents Vite's `vite:preloadError`, and a prevented preload
 * error makes Vite resolve the import to `undefined`; plain `lazy` would read `.default` from it and crash.
 * Here the page waits for that reload instead. A failed import that is a chunk error starts the same guarded reload.
 * When the reload guard refuses (a reload already ran for this path within the cooldown), the error reaches the
 * error boundary as before, so a real reload loop is still reported.
 */
export function lazyPage<T extends ComponentType<never>>(load: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(() =>
    load().then(
      (mod: unknown) => {
        if (isModule<T>(mod)) return mod;
        if (tryChunkReloadOnce()) return untilReload<{ default: T }>();
        throw new Error(LAZY_NO_MODULE_MESSAGE);
      },
      (error: unknown) => {
        if (isChunkLoadError(error) && tryChunkReloadOnce()) {
          markReactErrorHandled(error);
          return untilReload<{ default: T }>();
        }
        throw error;
      },
    ),
  );
}
