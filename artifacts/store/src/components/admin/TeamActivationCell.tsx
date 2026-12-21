import { formatDate } from "@/lib/format-date";
import type { AdminUser } from "@/components/admin/UserRoleControl";

/**
 * #536 (docs/design-notes/rbac-v1.md §12.2 A3, S23): whether a team member can already work in the panel.
 * A member with a password is active (with the last sign-in); one without sees the last invite's result and,
 * for a seller or courier, a button to send it again.
 */
export function TeamActivationCell({
  user,
  t,
  sending,
  onResend,
  canResend: allowed = true,
}: {
  user: AdminUser;
  t: (k: any) => string;
  sending: boolean;
  onResend: (u: AdminUser) => void;
  /** #542: false hides the button for someone who may not touch this member (§11.2). */
  canResend?: boolean;
}) {
  const last = user.last_sign_in_at
    ? t("Admin.Users.lastSignIn").replace("{date}", formatDate(user.last_sign_in_at))
    : t("Admin.Users.neverSignedIn");
  if (user.has_password) {
    return (
      <div>
        <div className="font-medium text-foreground">{t("Admin.Users.signInActive")}</div>
        <div className="text-xs text-muted-foreground">{last}</div>
      </div>
    );
  }
  const invite =
    user.invite_status === "sent"
      ? t("Admin.Users.inviteSent")
      : user.invite_status === "failed"
        ? t("Admin.Users.inviteFailed")
        : t("Admin.Users.inviteNone");
  const canResend = allowed && (user.role === "staff" || user.role === "courier");
  return (
    <div className="space-y-1">
      <div className={user.invite_status === "failed" ? "font-medium text-destructive" : "text-foreground"}>{invite}</div>
      <div className="text-xs text-muted-foreground">{last}</div>
      {canResend && (
        <button
          type="button"
          disabled={sending}
          onClick={() => onResend(user)}
          className="inline-flex min-h-11 items-center text-sm font-medium text-brand hover:underline disabled:opacity-50 md:min-h-0"
        >
          {sending ? t("Admin.Users.resendingInvite") : t("Admin.Users.resendInvite")}
        </button>
      )}
    </div>
  );
}
