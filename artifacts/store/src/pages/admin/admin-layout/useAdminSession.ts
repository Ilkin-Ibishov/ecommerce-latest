import { apiFetch } from "@/lib/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { selectUserRole } from "@/lib/queries/admin-reads";
import { apiUrl } from "@/lib/api";
import { adminFetch, ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";

export type AuthStatus = "checking" | "authed" | "unauthenticated" | "not_staff" | "courier" | "error";

export function useAdminSession() {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [inboxCount, setInboxCount] = useState<number>(0);
  const [sessionExpired, setSessionExpired] = useState(false);
  const authed = authStatus === "authed";
  const checkSeqRef = useRef(0);
  const verifyInFlightRef = useRef<Promise<void> | null>(null);

  const fetchBootstrapStatus = useCallback(async () => {
    try {
      const res = await apiFetch("/bootstrap/status");
      if (res.ok) {
        const json = await res.json();
        setBootstrapAvailable(json?.available === true);
      }
    } catch {
      // ignore
    }
  }, []);

  const verifySession = useCallback(() => {
    if (verifyInFlightRef.current) return verifyInFlightRef.current;
    const seq = ++checkSeqRef.current;
    const supabase = createClient();
    const run = (async () => {
      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();
        if (seq !== checkSeqRef.current) return;

        if (userError) {
          // Distinguish missing/expired session from transient network/auth failures.
          const msg = userError.message?.toLowerCase() ?? "";
          const isSessionMissing =
            userError.status === 401 ||
            userError.status === 403 ||
            msg.includes("session") ||
            msg.includes("jwt") ||
            msg.includes("token");
          if (isSessionMissing) {
            setUserRole(null);
            setUserId(null);
            setAuthStatus("unauthenticated");
            await fetchBootstrapStatus();
            return;
          }
          setUserRole(null);
          setUserId(null);
          setAuthStatus("error");
          return;
        }

        if (!user) {
          setUserRole(null);
          setUserId(null);
          setAuthStatus("unauthenticated");
          await fetchBootstrapStatus();
          return;
        }

        const { data, error: roleError } = await selectUserRole(supabase, user.id);
        if (seq !== checkSeqRef.current) return;

        if (roleError && roleError.code !== "PGRST116") {
          setUserRole(null);
          setUserId(null);
          setAuthStatus("error");
          return;
        }

        if (data?.role === "admin" || data?.role === "staff") {
          setUserRole(data.role);
          setUserId(user.id ?? null);
          setSessionExpired(false);
          setAuthStatus("authed");
        } else if (data?.role === "courier") {
          // Couriers sign in but have no admin screens yet (S10 adds their deliveries).
          setUserRole(data.role);
          setUserId(user.id ?? null);
          setAuthStatus("courier");
        } else {
          setUserRole(data?.role ?? null);
          setUserId(user.id ?? null);
          setAuthStatus("not_staff");
          await fetchBootstrapStatus();
        }
      } catch {
        if (seq !== checkSeqRef.current) return;
        setUserRole(null);
        setUserId(null);
        setAuthStatus("error");
      } finally {
        verifyInFlightRef.current = null;
      }
    })();
    verifyInFlightRef.current = run;
    return run;
  }, [fetchBootstrapStatus]);

  const refreshInboxCount = useCallback(async () => {
    if (!authed) return;
    try {
      const res = await adminFetch(apiUrl("/admin/inbox/count"));
      if (res.ok) {
        const json = await res.json();
        if (typeof json?.count === "number") {
          setInboxCount(json.count);
        }
      }
    } catch {
      // ignore
    }
  }, [authed]);

  useEffect(() => {
    if (authed) {
      refreshInboxCount();
    }
  }, [authed, refreshInboxCount]);

  useEffect(() => {
    if (!authed) return;
    const handleInboxChanged = () => {
      refreshInboxCount();
    };
    window.addEventListener("admin-inbox-changed", handleInboxChanged);
    return () => {
      window.removeEventListener("admin-inbox-changed", handleInboxChanged);
    };
  }, [authed, refreshInboxCount]);

  // Initial auth check + cross-tab / token-expiry subscription (SHL-007)
  useEffect(() => {
    verifySession();

    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        checkSeqRef.current += 1;
        setUserRole(null);
        setAuthStatus("unauthenticated");
        setInboxCount(0);
        void fetchBootstrapStatus();
      } else if (
        event === "SIGNED_IN" ||
        event === "TOKEN_REFRESHED" ||
        event === "USER_UPDATED"
      ) {
        void verifySession();
      }
    });

    const handleUnauthorized = () => {
      checkSeqRef.current += 1;
      setUserRole(null);
      setAuthStatus("unauthenticated");
      setInboxCount(0);
      setSessionExpired(true);
      toast({
        title: tRef.current("Admin.Common.error"),
        description: tRef.current("Admin.Counter.sessionExpired"),
        variant: "destructive",
      });
    };
    window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, [verifySession, fetchBootstrapStatus]);

  const handleSignOut = async (redirectTo: string | null = "/az") => {
    const supabase = createClient();
    try {
      await supabase.auth.signOut();
    } catch {
      // Even if signOut fails (e.g. network error), reset local UI state and leave admin.
    } finally {
      checkSeqRef.current += 1;
      setUserRole(null);
      setAuthStatus("unauthenticated");
      setInboxCount(0);
      if (redirectTo) {
        window.location.href = redirectTo;
      }
    }
  };

  return { authStatus, setAuthStatus, userRole, userId, bootstrapAvailable, inboxCount, authed, sessionExpired, verifySession, handleSignOut };
}
