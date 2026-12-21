import { useCallback, useState } from "react";
import type { AdminUser } from "@/components/admin/UserRoleControl";
import { useI18n } from "@/lib/i18n/context";
import {
  assignStoreRole, changeMemberRole, renameMember, resendInvite, type TeamRefusal, type TeamResult,
} from "@/lib/team/team-api";
import { refusalMessage } from "@/lib/team/team-labels";
import type { Assignment } from "@/lib/team/team-rules";

/**
 * #542 (§13.3): the member writes of the Team page. Each one reports a refusal as a plain sentence (§13.4) and asks
 * the page to reload the list and the roles (member counts change) when it succeeds.
 */
export function useMemberActions(onChanged: () => void) {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inviteSending, setInviteSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const finish = useCallback(<T,>(result: TeamResult<T>, okKey: string): TeamRefusal | null => {
    if (result.ok) {
      setNotice(t(okKey));
      onChanged();
      return null;
    }
    setError(refusalMessage(t, result.refusal));
    return result.refusal;
  }, [onChanged, t]);

  const run = useCallback(async <T,>(member: AdminUser, call: () => Promise<TeamResult<T>>, okKey: string) => {
    setError(null);
    setNotice(null);
    setBusyId(member.id);
    const result = await call();
    setBusyId(null);
    return finish(result, okKey);
  }, [finish]);

  const assign = useCallback((member: AdminUser, a: Assignment) => run<unknown>(
    member,
    () => (a.kind === "store_role" ? assignStoreRole(member.id, a.storeRoleId) : changeMemberRole(member.id, a.body)),
    "Admin.Team.roleChanged",
  ), [run]);

  const remove = useCallback((member: AdminUser) => run(
    member, () => changeMemberRole(member.id, { role: "customer" }), "Admin.Team.removed",
  ), [run]);

  const rename = useCallback((member: AdminUser, fullName: string) => run(
    member, () => renameMember(member.id, fullName), "Admin.Team.renamed",
  ), [run]);

  // #536 (S14): send the invite again; the list then shows the new result.
  const resend = useCallback(async (member: AdminUser) => {
    setError(null);
    setNotice(null);
    setInviteSending(member.id);
    const result = await resendInvite(member.id);
    setInviteSending(null);
    finish(result, "Admin.Users.inviteResent");
  }, [finish]);

  return {
    busyId, inviteSending, error, notice, assign, remove, rename, resend,
    clearError: () => setError(null), clearNotice: () => setNotice(null),
  };
}
