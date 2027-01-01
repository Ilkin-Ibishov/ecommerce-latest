import { useState, useEffect, useCallback } from "react";
import { useStorefrontAuth } from "@/lib/auth/storefront-auth";
import { createClient } from "@/lib/supabase/client";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";

export interface UserProfile {
  full_name: string | null;
  phone: string | null;
  default_address: string | null;
}

export function useProfile() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { user, authKnown } = useStorefrontAuth();
  const supabase = createClient();

  const fetchProfile = useCallback(async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { setProfile(null); setLoading(false); return; }
      const res = await userFetch(apiUrl("/profile"));
      if (res.ok) setProfile(await res.json());
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!authKnown) return;
    if (user) void fetchProfile();
    else { setProfile(null); setLoading(false); }
  }, [authKnown, user?.id, fetchProfile]);

  const updateProfile = useCallback(async (updates: Partial<Pick<UserProfile, "full_name" | "default_address">>) => {
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return false;
      const res = await userFetch(apiUrl("/profile"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const updated = await res.json();
        setProfile(updated);
        return true;
      }
    } catch {}
    finally { setSaving(false); }
    return false;
  }, []);

  return { profile, loading, saving, updateProfile, refetch: fetchProfile };
}
