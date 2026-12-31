import { callAdminRpc } from "./db-error";

type RpcAnswer = { data: unknown; error: unknown };

/** A session-user RPC that answers nothing (an audited write with no return value) reads as `{}`, never null. */
export function sessionAnswer({ data, error }: RpcAnswer): RpcAnswer {
  return { data: data ?? {}, error };
}

/**
 * A read the database answers for the signed-in user (it checks the role itself): money_summary, bank_state,
 * cash_box_state. Behind GET /admin/money/summary, /admin/bank, /admin/cash/box and GET /admin/today.
 */
export async function readAsSessionUser(
  admin: { rpc: (...args: never[]) => unknown },
  userId: string,
  fn: string,
  params: Record<string, unknown> = {},
): Promise<RpcAnswer> {
  return sessionAnswer(await callAdminRpc(admin, fn, { ...params, p_session_user: userId }));
}
