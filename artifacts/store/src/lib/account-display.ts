/** Returns the email only when it is a real user-facing address, never the internal phone-auth address. */
export function publicUserEmail(email: string | null | undefined): string | null {
  const trimmed = email?.trim();
  if (!trimmed || /@phoneauth\.internal$/i.test(trimmed)) return null;
  return trimmed;
}
