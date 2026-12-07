import { apiRequest } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";

/** `Authorization` header from the current Supabase session (an absent token yields `Bearer undefined`). */
export async function getAuthHeader(): Promise<{ Authorization: string }> {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  return { Authorization: `Bearer ${session?.access_token}` };
}

/** Shopper-session wrapper over `lib/api-client.ts`. */
export function userFetch(url: string, options: RequestInit = {}): Promise<Response> {
  return apiRequest(url, { ...options, auth: "user" });
}
