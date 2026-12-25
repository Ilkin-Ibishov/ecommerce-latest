import { useEffect, useLayoutEffect } from "react";
import { useLocation } from "wouter";
import { capturePageview, syncPostHogSurface } from "@/lib/posthog";

export function PostHogPageview() {
  const [location] = useLocation();
  useLayoutEffect(() => {
    syncPostHogSurface(location);
  }, [location]);
  useEffect(() => {
    capturePageview(location);
  }, [location]);
  return null;
}
