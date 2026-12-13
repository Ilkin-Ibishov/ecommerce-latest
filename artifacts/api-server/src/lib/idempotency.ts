import { createHash } from "node:crypto";
import type { Request } from "express";

// Stock audit AR-13: a double tap or a retry after a timeout must not place a second order or post a second
// adjustment. The client sends one Idempotency-Key (a UUID) per attempt and repeats it on every retry of that
// attempt. The server turns the key into the row's own id, scoped to the store, the user and the action, so a
// retry hits the primary key inside the same database transaction and nothing is written twice.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Fixed namespace for these ids (RFC 4122 name-based ids need one). Any constant UUID works; changing it would
// stop retries that are already in flight from matching their first attempt.
const NAMESPACE = "6f1c2a9e-3b7d-4c5e-9a41-2d8e7f60b913";

export type IdempotencyKey =
  | { ok: true; key: string | null }
  | { ok: false; status: 400; body: { error: string } };

/** Reads the optional Idempotency-Key header. A present but malformed key is a 400, not ignored. */
export function readIdempotencyKey(req: Request): IdempotencyKey {
  const raw = req.get("idempotency-key");
  if (raw === undefined || raw.trim() === "") return { ok: true, key: null };
  const key = raw.trim().toLowerCase();
  if (!UUID_RE.test(key)) {
    return { ok: false, status: 400, body: { error: "Idempotency-Key must be a UUID" } };
  }
  return { ok: true, key };
}

function uuidBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replace(/-/g, ""), "hex");
}

/** RFC 4122 version 5 (SHA-1, name-based) UUID. */
export function uuidV5(name: string, namespace: string = NAMESPACE): string {
  const hash = createHash("sha1").update(uuidBytes(namespace)).update(name, "utf8").digest();
  const b = Buffer.from(hash.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The row id for one attempt. The same store, user, action and key always give the same id; anything else gives
 * a different one, so one user's key can never match another user's row or another store's row.
 */
export function idForAttempt(action: string, storeId: string, userId: string, key: string): string {
  return uuidV5(`${action}:${storeId}:${userId}:${key}`);
}

/** True for a unique violation on the given constraint (Postgres 23505). */
export function isDuplicateOf(error: unknown, constraint: string): boolean {
  const e = error as { code?: string; message?: string; details?: string } | null;
  if (!e || e.code !== "23505") return false;
  return `${e.message ?? ""} ${e.details ?? ""}`.includes(constraint);
}
