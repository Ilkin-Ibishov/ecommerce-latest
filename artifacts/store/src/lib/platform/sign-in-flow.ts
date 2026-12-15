import { getControlPlaneClient } from "./client";
import { platformFetch } from "./fetch";

/**
 * Calls of the platform sign-in (boards 70 / M26): e-mail + password against the control-plane Auth project, then a
 * TOTP code. An account with a verified authenticator signs in through `/platform/auth/session`; an account without
 * one gets a plain session from `/platform/auth/login`, then enrols an authenticator (`mfa/enroll`, `mfa/verify`).
 * No result says which step was wrong (the API audits every attempt).
 */
export type PlatformStep =
  | { kind: "totp"; factorId: string }
  | { kind: "enroll"; factorId: string; qrCode: string; secret: string }
  | { kind: "done" }
  | { kind: "failed" };

async function bodyOf(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

/** Decides the next step for the user that is signed in to Auth. */
export async function nextStep(): Promise<PlatformStep> {
  const client = getControlPlaneClient();
  const { data: factors } = await client.auth.mfa.listFactors();
  const verified = factors?.totp?.[0];
  if (verified) return { kind: "totp", factorId: verified.id };

  const login = await platformFetch("/platform/auth/login", { method: "POST" });
  if (!login.ok) return { kind: "failed" };
  const enroll = await platformFetch("/platform/auth/mfa/enroll", { method: "POST" });
  if (!enroll.ok) return { kind: "failed" };
  const json = (await bodyOf(enroll)).data as { factor_id?: string; totp?: { qr_code?: string; secret?: string } } | undefined;
  if (!json?.factor_id || !json.totp?.qr_code || !json.totp.secret) return { kind: "failed" };
  return { kind: "enroll", factorId: json.factor_id, qrCode: json.totp.qr_code, secret: json.totp.secret };
}

/** First step: e-mail and password. Resolves to the next step, or "failed" for any reason. */
export async function signInWithPassword(email: string, password: string): Promise<PlatformStep> {
  const client = getControlPlaneClient();
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return { kind: "failed" };
  const step = await nextStep();
  if (step.kind === "failed") await client.auth.signOut();
  return step;
}

/** Second step: the 6-digit code. True when the server session is open. */
export async function submitTotp(step: { kind: "totp" | "enroll"; factorId: string }, code: string): Promise<boolean> {
  const path = step.kind === "totp" ? "/platform/auth/session" : "/platform/auth/mfa/verify";
  const res = await platformFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ factor_id: step.factorId, code }),
  });
  return res.ok;
}

export async function leave(): Promise<void> {
  await getControlPlaneClient().auth.signOut();
}

/** Groups a TOTP secret in fours for reading aloud: "JBSWY3DPEHPK3PXP" -> "JBSW Y3DP EHPK 3PXP". */
export const groupSecret = (secret: string): string => secret.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
