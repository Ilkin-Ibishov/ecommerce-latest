import { Suspense, type ReactNode } from "react";
import { useLocation } from "wouter";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { D_CONTAINER } from "@/lib/design/d-classes";

/** Shared loading fallback (Design D: silent for 300 ms, then calm skeleton). */
export function PageFallback() {
  const show = useDelayedFlag(true, 300);
  if (!show) return <div className="min-h-[100dvh]" aria-busy="true" />;
  return (
    <div className={`${D_CONTAINER} py-8 space-y-6`} aria-busy="true">
      <div className="d-skeleton h-8 w-48 bg-muted rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
        <div className="d-skeleton h-28 bg-muted rounded-xl" />
      </div>
      <div className="d-skeleton h-64 w-full bg-muted rounded-xl" />
    </div>
  );
}

/** Route boundary that catches render/chunk errors and suspends with PageFallback. */
export function RouteSuspense({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return (
    <AppErrorBoundary resetKey={location}>
      <Suspense fallback={<PageFallback />}>
        {children}
      </Suspense>
    </AppErrorBoundary>
  );
}
