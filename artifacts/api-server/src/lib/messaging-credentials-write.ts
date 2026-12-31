import { getAdminSupabase } from "./supabase";
import {
  KEY_VERSION,
  encryptToken,
  evolutionInstanceId,
  toBytea,
  type EvolutionStatus,
  type Provider,
} from "./messaging-credentials-core";

// The writes to a store's messaging_credentials rows. Import them through messaging-credentials.ts, which re-exports
// them, so a test that mocks that module mocks these too (#914).

export async function saveCredentials(
  storeId: string,
  input: { instanceId: string; token: string; senderPhone?: string | null; updatedBy: string },
): Promise<void> {
  const { ciphertext, iv, tag } = encryptToken(input.token);
  const now = new Date().toISOString();
  const { error } = await (getAdminSupabase(storeId) as any).from("messaging_credentials").upsert(
    {
      store_id: storeId, provider: "ultramsg", instance_id: input.instanceId,
      token_ciphertext: toBytea(ciphertext), token_iv: toBytea(iv), token_tag: toBytea(tag),
      key_version: KEY_VERSION, token_last4: input.token.slice(-4),
      sender_phone: input.senderPhone ?? null, status: "connected",
      last_checked_at: now, updated_by: input.updatedBy, updated_at: now,
    },
    { onConflict: "store_id,provider" },
  );
  if (error) throw new Error(error.message);
}

export async function saveEvolutionCredentials(
  storeId: string,
  input: { token: string; status: EvolutionStatus; senderPhone?: string | null; updatedBy: string },
): Promise<void> {
  const now = new Date().toISOString();
  const db = getAdminSupabase(storeId) as any;

  if (!input.token) {
    let q = db.from("messaging_credentials")
      .update({
        status: input.status,
        ...(input.status === "connecting" ? { sender_phone: input.senderPhone ?? null } : {}),
        last_checked_at: now, updated_by: input.updatedBy, updated_at: now,
      })
      .eq("store_id", storeId).eq("provider", "evolution");
    // Do not regress an already-connected instance back to connecting on a race.
    if (input.status === "connecting") q = q.neq("status", "connected");
    const { data, error } = await q.select("store_id").maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return;
    if (input.status === "connecting") {
      const { data: current, error: curErr } = await db
        .from("messaging_credentials").select("status").eq("store_id", storeId).eq("provider", "evolution").maybeSingle();
      if (curErr) throw new Error(curErr.message);
      if (current?.status === "connected") return;
    }
    throw new Error("evolution_token_missing");
  }

  const { ciphertext, iv, tag } = encryptToken(input.token);
  const { error } = await db.from("messaging_credentials").upsert(
    {
      store_id: storeId, provider: "evolution", instance_id: evolutionInstanceId(storeId),
      token_ciphertext: toBytea(ciphertext), token_iv: toBytea(iv), token_tag: toBytea(tag),
      key_version: KEY_VERSION, token_last4: input.token.slice(-4),
      sender_phone: input.senderPhone ?? null, status: input.status,
      last_checked_at: now, updated_by: input.updatedBy, updated_at: now,
    },
    { onConflict: "store_id,provider" },
  );
  if (error) throw new Error(error.message);
}

/** `storeId` is storeIdOfEvolutionInstance(instanceId), parsed once by the webhook (#904). */
export async function updateEvolutionConnectionState(
  storeId: string,
  instanceId: string,
  update: { status: EvolutionStatus; senderPhone?: string | null },
): Promise<boolean> {
  const now = new Date().toISOString();
  let query = (getAdminSupabase(storeId) as any)
    .from("messaging_credentials")
    .update({
      status: update.status, last_checked_at: now, updated_at: now,
      ...(update.senderPhone ? { sender_phone: update.senderPhone } : {}),
    })
    .eq("store_id", storeId).eq("provider", "evolution").eq("instance_id", instanceId);
  if (update.status === "connecting") {
    query = query.neq("status", "connected");
  }
  const { data, error } = await query.select("store_id").maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function deleteCredentials(storeId: string, provider?: Provider): Promise<void> {
  let query = (getAdminSupabase(storeId) as any)
    .from("messaging_credentials").delete().eq("store_id", storeId);
  if (provider) query = query.eq("provider", provider);
  const { error } = await query;
  if (error) throw new Error(error.message);
}
