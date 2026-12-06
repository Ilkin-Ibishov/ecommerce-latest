/**
 * Internal Auth address of a phone-sign-in user. The store id is part of it, so the same
 * number can have an account in each store (Auth phones are unique per project; emails are
 * not shown to anyone and never receive mail).
 */
export function phoneAuthEmail(phone: string, storeId: string): string {
  return `${phone.replace(/\D/g, "")}.${storeId}@phoneauth.internal`;
}

type RpcClient = {
  rpc(fn: "find_auth_user_id_by_email", args: { p_email: string }): PromiseLike<{
    data: string | null;
    error: { message: string } | null;
  }>;
};

/** Auth user id for an internal address (SQL function find_auth_user_id_by_email), or null. */
export async function findAuthUserIdByEmail(
  admin: unknown,
  email: string,
): Promise<{ id: string | null; error: { message: string } | null }> {
  const { data, error } = await (admin as RpcClient).rpc("find_auth_user_id_by_email", { p_email: email });
  return { id: data ?? null, error };
}
