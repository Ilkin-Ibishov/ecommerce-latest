import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { selectUserRole } from "@/lib/queries/admin-reads";
import { apiUrl } from "@/lib/api";
import { adminFetch, ADMIN_UNAUTHORIZED_EVENT } from "@/lib/admin-fetch";
import { setSentryUser } from "@/lib/sentry";
import { identifyPostHogUser, resetPostHogUser } from "@/lib/posthog";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";
import { NO_ACCESS, legacyAccess, sameAccess, type AdminAccess } from "@/lib/admin-access";
import { fetchAdminMe, loadAdminAccess } from "./load-admin-access";

export type AuthStatus = "checking" | "authed" | "unauthenticated" | "not_staff" | "courier" | "error";

function isSessionMissingError(err: { status?: number; message?: string }): boolean {
  const msg = err.message?.toLowerCase() ?? "";
  return err.status === 401 || err.status === 403 || msg.includes("session") || msg.includes("jwt") || msg.includes("token");
}

function preloadAdminShell(): void {
  void import("./AdminAuthedShell").catch(() => undefined);
}

export function useAdminSession() {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userDisplayName, setUserDisplayName] = useState<string | null>(null);
  // #541: what the menu, tabs and buttons follow (GET /admin/me, or users.role against an old API).
  const [access, setAccess] = useState<AdminAccess>(NO_ACCESS);
  const accessRefreshRef = useRef<Promise<void> | null>(null);
  const bootstrapAvailable = false;
  const [inboxCount, setInboxCount] = useState<number>(0);
  const [sessionExpired, setSessionExpired] = useState(false);
  const authed = authStatus === "authed";
  const checkSeqRef = useRef(0);
  const verifyInFlightRef = useRef<Promise<void> | null>(null);
  const queryClient = useContext(QueryClientContext);
  const queryClientRef = useRef(queryClient);
  queryClientRef.current = queryClient;

  const clearSessionUser = useCallback((nextStatus: AuthStatus) => {
    setUserRole(null);
    setUserId(null);
    setUserDisplayName(null);
    setSentryUser(null);
    resetPostHogUser();
    setAuthStatus(nextStatus);
  }, []);

  const verifySession = useCallback(() => {
    if (verifyInFlightRef.current) return verifyInFlightRef.current;
    const seq = ++checkSeqRef.current;
    const supabase = createClient();
    const run = (async () => {
      try {
        const sessionResult =
          typeof supabase.auth.getSession === "function" ? await supabase.auth.getSession() : null;
        if (seq !== checkSeqRef.current) return;

        if (sessionResult?.error) {
          clearSessionUser(isSessionMissingError(sessionResult.error) ? "unauthenticated" : "error");
          return;
        }

        if (sessionResult && !sessionResult.data.session) {
          clearSessionUser("unauthenticated");
          return;
        }

        const localSession = sessionResult?.data.session;
        if (localSession?.access_token) {
          preloadAdminShell();
        }

        let user: { id: string } | null =
          localSession?.user?.id && localSession.access_token ? localSession.user : null;

        if (!user) {
          const {
            data: { user: fetchedUser },
            error: userError,
          } = await supabase.auth.getUser();
          if (seq !== checkSeqRef.current) return;

          if (userError) {
            clearSessionUser(isSessionMissingError(userError) ? "unauthenticated" : "error");
            return;
          }

          if (!fetchedUser) {
            clearSessionUser("unauthenticated");
            return;
          }
          user = fetchedUser;
          preloadAdminShell();
        }

        const [{ data, error: roleError }, meResult] = await Promise.all([
          selectUserRole(supabase, user.id),
          fetchAdminMe(),
        ]);
        if (seq !== checkSeqRef.current) return;

        if (roleError && roleError.code !== "PGRST116") {
          setUserRole(null);
          setUserId(null);
          setUserDisplayName(null);
          setAuthStatus("error");
          return;
        }

        const displayName = data?.full_name?.trim() || data?.phone?.trim() || null;

        setSentryUser(user.id ?? null);
        identifyPostHogUser(user.id ?? null, { role: data?.role ?? null, surface: "admin" });
        if (data?.role === "admin" || data?.role === "staff") {
          setUserRole(data.role);
          setUserId(user.id ?? null);
          setUserDisplayName(displayName);
          if (meResult.kind === "not_team") {
            setAccess(NO_ACCESS);
            setAuthStatus("not_staff");
          } else {
            // An unreachable or failing /admin/me must not lock the panel (it did not depend on the API before): the
            // legacy view from users.role stands until a refresh on focus or navigation reads the real keys. The API
            // still checks every request.
            const next = meResult.kind === "ok" ? meResult.access : legacyAccess(data.role);
            setAccess((prev) => (sameAccess(prev, next) ? prev : next));
            setSessionExpired(false);
            setAuthStatus("authed");
          }
        } else if (data?.role === "courier") {
          // Couriers sign in but have no admin screens yet (S10 adds their deliveries).
          setUserRole(data.role);
          setUserId(user.id ?? null);
          setUserDisplayName(displayName);
          setAuthStatus("courier");
        } else {
          setUserRole(data?.role ?? null);
          setUserId(user.id ?? null);
          setUserDisplayName(displayName);
          setAuthStatus("not_staff");
        }
      } catch {
        if (seq !== checkSeqRef.current) return;
        clearSessionUser("error");
      } finally {
        verifyInFlightRef.current = null;
      }
    })();
    verifyInFlightRef.current = run;
    return run;
  }, [clearSessionUser]);

  /**
   * #541 (§9.5): read GET /admin/me again, so a changed store role changes the menu without a new sign-in. A failed
   * read keeps the current access; a 403 (no longer on the team) re-checks the whole session.
   */
  const refreshAccess = useCallback(() => {
    if (!authed || (userRole !== "admin" && userRole !== "staff")) return Promise.resolve();
    if (accessRefreshRef.current) return accessRefreshRef.current;
    const seq = checkSeqRef.current;
    const run = loadAdminAccess(userRole)
      .then((loaded) => {
        if (seq !== checkSeqRef.current) return;
        if (loaded.kind === "ok") setAccess((prev) => (sameAccess(prev, loaded.access) ? prev : loaded.access));
        else if (loaded.kind === "not_team") void verifySession();
      })
      .finally(() => { accessRefreshRef.current = null; });
    accessRefreshRef.current = run;
    return run;
  }, [authed, userRole, verifySession]);

  useEffect(() => {
    if (!authed) return;
    const onFocus = () => void refreshAccess();
    const onVisible = () => { if (document.visibilityState === "visible") void refreshAccess(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [authed, refreshAccess]);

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
    const resetSignedOutState = () => {
      checkSeqRef.current += 1;
      setAccess(NO_ACCESS);
      setInboxCount(0);
      clearSessionUser("unauthenticated");
      queryClientRef.current?.removeQueries({ queryKey: ["admin"] });
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        resetSignedOutState();
      } else if (
        event === "SIGNED_IN" ||
        event === "TOKEN_REFRESHED" ||
        event === "USER_UPDATED"
      ) {
        void verifySession();
      }
    });

    const handleUnauthorized = () => {
      resetSignedOutState();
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
  }, [verifySession, clearSessionUser]);

  const handleSignOut = async (redirectTo: string | null = "/az") => {
    const supabase = createClient();
    try {
      await supabase.auth.signOut();
    } catch {
      // Even if signOut fails (e.g. network error), reset local UI state and leave admin.
    } finally {
      checkSeqRef.current += 1;
      setAccess(NO_ACCESS);
      setInboxCount(0);
      clearSessionUser("unauthenticated");
      queryClientRef.current?.removeQueries({ queryKey: ["admin"] });
      if (redirectTo) {
        window.location.href = redirectTo;
      }
    }
  };

  return {
    authStatus, setAuthStatus, userRole, userId, userDisplayName, access, bootstrapAvailable, inboxCount, authed, sessionExpired,
    verifySession, refreshAccess, handleSignOut,
  };
}
