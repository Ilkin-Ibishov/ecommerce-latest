import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { setSentryUser } from "@/lib/sentry";

export interface StorefrontAuthValue {
  user: User | null;
  /** False until initial `getUser()` resolves or an auth state event fires. */
  authKnown: boolean;
  signOut: () => Promise<void>;
}

const StorefrontAuthContext = createContext<StorefrontAuthValue | null>(null);

function useSupabaseAuthSubscription(enabled: boolean, reportSentry: boolean): StorefrontAuthValue {
  const [user, setUser] = useState<User | null>(null);
  const [authKnown, setAuthKnown] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const supabase = createClient();
    let active = true;
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!active) return;
        const nextUser = data.user ?? null;
        setUser(nextUser);
        if (reportSentry) setSentryUser(nextUser?.id ?? null);
      })
      .catch(() => {
        /* treated as signed out */
      })
      .finally(() => {
        if (active) setAuthKnown(true);
      });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setAuthKnown(true);
      if (reportSentry) setSentryUser(nextUser?.id ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [enabled, reportSentry]);

  const signOut = useCallback(async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    setUser(null);
    if (reportSentry) setSentryUser(null);
  }, [reportSentry]);

  return useMemo(() => ({ user, authKnown, signOut }), [user, authKnown, signOut]);
}

/** Single shared Supabase auth listener for all storefront pages and chrome (Header, Profile, Checkout, Wishlist). */
export function StorefrontAuthProvider({ children }: { children: ReactNode }) {
  const value = useSupabaseAuthSubscription(true, true);
  return <StorefrontAuthContext.Provider value={value}>{children}</StorefrontAuthContext.Provider>;
}

/**
 * Reads the shared storefront auth session. When rendered outside `StorefrontAuthProvider` (e.g. isolated unit tests),
 * falls back to a local subscription so components remain self-contained.
 */
export function useStorefrontAuth(): StorefrontAuthValue {
  const ctx = useContext(StorefrontAuthContext);
  const fallback = useSupabaseAuthSubscription(ctx === null, false);
  return ctx ?? fallback;
}
