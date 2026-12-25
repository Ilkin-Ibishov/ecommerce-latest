/**
 * Platform auth context — manages super admin session state.
 * Wraps /platform/* routes and redirects to /platform/login if unauthenticated.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getControlPlaneClient } from "./client";
import { platformFetch } from "./fetch";
import { setSentryUser } from "@/lib/sentry";
import { identifyPostHogUser, resetPostHogUser } from "@/lib/posthog";

interface PlatformAuthState {
  user: User | null;
  session: Session | null;
  loading: boolean;
  /** Whether the server-side control_plane_session is confirmed active */
  serverSessionReady: boolean;
  signOut: () => Promise<void>;
}

const PlatformAuthContext = createContext<PlatformAuthState>({
  user: null,
  session: null,
  loading: true,
  serverSessionReady: false,
  signOut: async () => {},
});

export function usePlatformAuth() {
  return useContext(PlatformAuthContext);
}

export function PlatformAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverSessionReady, setServerSessionReady] = useState(false);

  useEffect(() => {
    const client = getControlPlaneClient();

    // Get initial session
    client.auth.getSession().then(async ({ data: { session: s } }) => {
      setSession(s);
      setUser(s?.user ?? null);
      setSentryUser(s?.user?.id ?? null);
      if (s?.user?.id) {
        identifyPostHogUser(s.user.id, { role: "platform_admin", surface: "platform" });
      } else {
        resetPostHogUser();
      }

      // If we have a Supabase session, verify whether a server-side session is already active
      if (s?.access_token) {
        try {
          const probe = await platformFetch("/platform/stores?page=1&pageSize=1");
          if (probe.ok || probe.status !== 403) {
            setServerSessionReady(true);
          }
          // If 403, server session is missing, expired, or awaiting MFA — stay on login
        } catch {
          // Network error — assume not ready
        }
      }

      setLoading(false);
    });

    // Listen for auth changes
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setUser(s?.user ?? null);
      setSentryUser(s?.user?.id ?? null);
      if (s?.user?.id) {
        identifyPostHogUser(s.user.id, { role: "platform_admin", surface: "platform" });
      } else {
        resetPostHogUser();
      }
      if (!s) {
        setServerSessionReady(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    // End server-side session
    try {
      await platformFetch("/platform/auth/session", { method: "DELETE" });
    } catch {
      // Best effort
    }
    const client = getControlPlaneClient();
    await client.auth.signOut();
    setSentryUser(null);
    resetPostHogUser();
    setUser(null);
    setSession(null);
    setServerSessionReady(false);
  };

  return (
    <PlatformAuthContext.Provider value={{ user, session, loading, serverSessionReady, signOut }}>
      {children}
    </PlatformAuthContext.Provider>
  );
}
