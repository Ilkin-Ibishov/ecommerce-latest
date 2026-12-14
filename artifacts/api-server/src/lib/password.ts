import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { COMMON_PASSWORDS } from "./common-passwords";

/**
 * Password hashing and rules (design note password-sign-in.md). scrypt from node:crypto with OWASP-equivalent
 * settings N=2^14, r=8, p=5: 16 MiB per hash, so parallel sign-ins cannot exhaust a small server.
 * Stored as `scrypt$<logN>$<r>$<p>$<salt>$<key>` (base64url).
 */
const LOG_N = 14;
const R = 8;
const P = 5;
const KEY_LEN = 32;
const SALT_LEN = 16;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

function scrypt(password: string, salt: Buffer, logN: number, r: number, p: number): Promise<Buffer> {
  const opts: ScryptOptions = { N: 2 ** logN, r, p, maxmem: 256 * 2 ** logN * r };
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize("NFKC"), salt, KEY_LEN, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await scrypt(password, salt, LOG_N, R, P);
  return `scrypt$${LOG_N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

type Parsed = { logN: number; r: number; p: number; salt: Buffer; key: Buffer };

function parse(stored: string): Parsed | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [logN, r, p] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  // Bounds stop a tampered row from asking for an absurd amount of memory or time.
  if (![logN, r, p].every(Number.isInteger) || logN < 10 || logN > 17 || r < 1 || r > 16 || p < 1 || p > 16) return null;
  const salt = Buffer.from(parts[4], "base64url");
  const key = Buffer.from(parts[5], "base64url");
  if (salt.length < 16 || key.length !== KEY_LEN) return null;
  return { logN, r, p, salt, key };
}

/** True when the password matches. A malformed hash never matches. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  const key = await scrypt(password, parsed.salt, parsed.logN, parsed.r, parsed.p);
  return timingSafeEqual(key, parsed.key);
}

/** True when the hash was made with other settings and should be rewritten after a good sign-in. */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  return !parsed || parsed.logN !== LOG_N || parsed.r !== R || parsed.p !== P;
}

// Spends the same time as a real check when there is no account (design note case 3).
const DUMMY_HASH = `scrypt$${LOG_N}$${R}$${P}$${Buffer.alloc(SALT_LEN).toString("base64url")}$${Buffer.alloc(KEY_LEN).toString("base64url")}`;
export async function dummyVerify(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_HASH);
}

export type PasswordProblem = "too_short" | "too_long" | "too_common" | "contains_phone" | "too_simple";

const RUNS = ["0123456789", "9876543210", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** Why a new password is refused, or null when it is fine. `phone` is the account's canonical +994 number. */
export function passwordProblem(password: string, phone: string): PasswordProblem | null {
  const chars = [...password];
  if (chars.length < PASSWORD_MIN) return "too_short";
  if (chars.length > PASSWORD_MAX) return "too_long";
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return "too_common";
  const national = phone.replace(/\D/g, "").slice(-9);
  if (national.length === 9 && lower.replace(/\D/g, "").includes(national)) return "contains_phone";
  if (new Set(chars).size === 1) return "too_simple";
  if (RUNS.some((run) => run.includes(lower))) return "too_simple";
  return null;
}
