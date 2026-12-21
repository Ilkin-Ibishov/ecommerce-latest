// @vitest-environment jsdom
import { Suspense, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

// #554: after a deploy, an old admin tab opening the till or the new-product page must reload quietly to the new
// build instead of crashing with "Cannot read properties of undefined (reading 'default')".

const sentryMocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  setUser: vi.fn(),
  addBreadcrumb: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: "BrowserTracing" })),
  replayIntegration: vi.fn(() => ({ name: "Replay" })),
}));

vi.mock("@sentry/react", () => sentryMocks);
vi.mock("@/lib/store-context", () => ({ getStoreId: () => "store-test-1" }));

import {
  handleVitePreloadError,
  initSentry,
  isChunkLoadError,
  isNoiseDuringChunkReload,
  resetChunkReloadStateForTests,
  tryChunkReloadOnce,
} from "@/lib/sentry";
import { lazyPage, LAZY_NO_MODULE_MESSAGE } from "@/lib/lazy-page";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";

/**
 * Vite 7's preload helper (`__vitePreload`), reduced to the import path: when the import fails it dispatches a
 * cancelable `vite:preloadError`, and rethrows only when nobody prevented it (a prevented error resolves to
 * undefined). `prevented` records whether our listener prevented it.
 */
const prevented: boolean[] = [];
function vitePreload<T>(baseModule: () => Promise<T>): Promise<T> {
  function handlePreloadError(err: unknown): undefined {
    const e = new Event("vite:preloadError", { cancelable: true }) as Event & { payload?: unknown };
    e.payload = err;
    window.dispatchEvent(e);
    prevented.push(e.defaultPrevented);
    if (!e.defaultPrevented) throw err;
    return undefined;
  }
  return baseModule().catch(handlePreloadError) as Promise<T>;
}

function Till(): ReactNode {
  return <div>Till page</div>;
}

const staleChunk = () => new TypeError("Failed to fetch dynamically imported module: /assets/CounterPage-old.js");

async function renderLazy(load: () => Promise<{ default: () => ReactNode }>) {
  const Page = lazyPage(load);
  await act(async () => {
    render(
      <AppErrorBoundary title="Crash" description="Try again" retryLabel="Reload">
        <Suspense fallback={<div>Loading</div>}>
          <Page />
        </Suspense>
      </AppErrorBoundary>,
    );
  });
  // Let the rejected or resolved import settle and React retry the lazy component.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("lazyPage after a deploy (#554)", () => {
  const originalLocation = window.location;
  let reloadMock: ReturnType<typeof vi.fn>;
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    prevented.length = 0;
    window.sessionStorage.clear();
    resetChunkReloadStateForTests();
    reloadMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/admin/counter", reload: reloadMock },
    });
    window.addEventListener("vite:preloadError", handleVitePreloadError);
    consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("VITE_SENTRY_DSN", "https://public@example.ingest.sentry.io/1");
    await initSentry();
  });

  afterEach(() => {
    cleanup();
    window.removeEventListener("vite:preloadError", handleVitePreloadError);
    consoleSpy.mockRestore();
    vi.unstubAllEnvs();
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
  });

  it("a stale chunk waits for the reload: no TypeError, no error screen, nothing sent to Sentry", async () => {
    await renderLazy(() => vitePreload(() => Promise.reject(staleChunk())));

    // Not prevented, so Vite rejects the import instead of resolving it to undefined for every other caller.
    expect(prevented).toEqual([false]);
    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sentryMocks.captureException).not.toHaveBeenCalled();
  });

  it("a chunk error that reaches the loader directly starts the same single reload", async () => {
    await renderLazy(() => Promise.reject(staleChunk()));

    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sentryMocks.captureException).not.toHaveBeenCalled();
  });

  it("keeps the loop guard: a second stale chunk on the same path within the cooldown shows the error once", async () => {
    window.sessionStorage.setItem("satio:chunk-reload:/admin/counter", String(Date.now()));

    await renderLazy(() => vitePreload(() => Promise.reject(staleChunk())));

    expect(reloadMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(sentryMocks.captureException).toHaveBeenCalledTimes(1);
  });

  it("an import that gives no module and cannot reload fails as a chunk error, not a TypeError", async () => {
    window.sessionStorage.setItem("satio:chunk-reload:/admin/counter", String(Date.now()));

    await renderLazy(() => Promise.resolve(undefined as unknown as { default: () => ReactNode }));

    expect(screen.getByRole("alert")).toBeTruthy();
    const reported = sentryMocks.captureException.mock.calls[0]?.[0] as Error;
    expect(reported.message).toBe(LAZY_NO_MODULE_MESSAGE);
    expect(isChunkLoadError(reported)).toBe(true);
  });

  it("a loader that picks a named export (the storefront header) waits for the reload too", async () => {
    await renderLazy(() =>
      vitePreload<{ LoginModal: () => ReactNode }>(() => Promise.reject(staleChunk())).then((m) => ({ default: m.LoginModal })),
    );

    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sentryMocks.captureException).not.toHaveBeenCalled();
  });

  it("drops a stale-chunk event from another import (the dictionary loaders) once the reload is under way", async () => {
    const initArg = sentryMocks.init.mock.calls[0][0] as { beforeSend: (ev: Record<string, unknown>) => unknown };
    const chunkEvent = { exception: { values: [{ value: staleChunk().message }] } };
    const otherEvent = { exception: { values: [{ value: "Cannot read properties of null" }] } };

    expect(initArg.beforeSend(chunkEvent)).not.toBeNull();
    await vitePreload(() => Promise.reject(staleChunk())).catch(() => undefined);
    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(isNoiseDuringChunkReload(chunkEvent)).toBe(true);
    expect(initArg.beforeSend(chunkEvent)).toBeNull();
    expect(initArg.beforeSend(otherEvent)).not.toBeNull();
  });

  it("starts no endless wait when the reload guard cannot be written", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(tryChunkReloadOnce()).toBe(false);
    await renderLazy(() => Promise.reject(staleChunk()));

    expect(reloadMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
    setItem.mockRestore();
  });

  it("renders the page when the chunk loads", async () => {
    await renderLazy(() => vitePreload(() => Promise.resolve({ default: Till })));

    expect(screen.getByText("Till page")).toBeTruthy();
    expect(reloadMock).not.toHaveBeenCalled();
  });
});
