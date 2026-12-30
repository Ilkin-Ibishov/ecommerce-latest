import { callAdminRpc } from "./db-error";

/**
 * A read the database answers for the signed-in user (it checks the role itself): money_summary, bank_state,
 * cash_box_state. Behind GET /admin/money/summary, /admin/bank, /admin/cash/box and GET /admin/today.
 */
export async function readAsSessionUser(
  admin: { rpc: (...args: never[]) => unknown },
  userId: string,
  fn: string,
  params: Record<string, unknown> = {},
): Promise<{ data: unknown; error: unknown }> {
  const { data, error } = await callAdminRpc(admin, fn, { ...params, p_session_user: userId });
  return { data: data ?? {}, error };
}
