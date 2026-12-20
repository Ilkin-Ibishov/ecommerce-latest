import { Link } from "wouter";
import { ShieldCheck, UserCheck, User, Truck } from "lucide-react";
import type { Column } from "@/components/admin/DataTable";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";
import { TeamActivationCell } from "@/components/admin/TeamActivationCell";

// "admin" is the store owner (one per store, never given here), "staff" a seller.
export type StoreRole = "admin" | "staff" | "courier" | "customer";
// The roles the owner can give.
export type AssignableRole = Exclude<StoreRole, "admin">;

export interface AdminUser {
  id: string;
  phone: string;
  full_name: string | null;
  role: StoreRole;
  created_at: string;
  order_count: number;
  // Team rows only (#536).
  has_password?: boolean;
  last_sign_in_at?: string | null;
  invite_status?: "sent" | "failed" | null;
  invite_error?: string | null;
}

export interface UserRoleControlProps {
  userId: string;
  role: StoreRole;
  callerId: string | null;
  saving: boolean;
  onChangeRole: (newRole: AssignableRole) => void;
}

export function UserRoleBadge({ role }: { role: StoreRole }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
        role === "admin"
          ? "bg-purple-500/20 text-purple-400"
          : role === "staff"
          ? "bg-blue-500/20 text-blue-400"
          : role === "courier"
          ? "bg-amber-500/20 text-amber-500"
          : "bg-muted text-muted-foreground"
      }`}
    >
      {role === "admin" ? (
        <ShieldCheck size={13} className="shrink-0" />
      ) : role === "staff" ? (
        <UserCheck size={13} className="shrink-0" />
      ) : role === "courier" ? (
        <Truck size={13} className="shrink-0" />
      ) : (
        <User size={13} className="shrink-0" />
      )}
      {role === "admin"
        ? t("Admin.Users.roleAdmin")
        : role === "staff"
        ? t("Admin.Users.roleStaff")
        : role === "courier"
        ? t("Admin.Users.roleCourier")
        : t("Admin.Users.roleCustomer")}
    </span>
  );
}

export function UserRoleControl({
  userId,
  role,
  callerId,
  saving,
  onChangeRole,
}: UserRoleControlProps) {
  const { t } = useI18n();
  const isSelf = callerId === userId;
  const isOtherAdmin = !isSelf && role === "admin";

  return (
    <div className="flex items-center justify-end gap-1.5">
      <select
        value={role}
        disabled={saving || isSelf || isOtherAdmin}
        title={
          isSelf
            ? t("Admin.Users.cannotDemoteSelf")
            : isOtherAdmin
              ? t("Admin.Users.error.cannot_demote_admin")
              : undefined
        }
        onChange={(e) => onChangeRole(e.target.value as AssignableRole)}
        className="px-2.5 py-1 rounded-lg text-xs font-medium border border-border bg-card text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
        aria-label={t("Admin.Users.changeRole")}
      >
        <option value="customer">{t("Admin.Users.roleCustomer")}</option>
        <option value="staff">{t("Admin.Users.roleStaff")}</option>
        <option value="courier">{t("Admin.Users.roleCourier")}</option>
        {/* One owner per store: the owner's row shows the role, nobody else can be given it. */}
        {role === "admin" && <option value="admin" disabled>{t("Admin.Users.roleAdmin")}</option>}
      </select>
      {isSelf && (
        <span
          className="text-[11px] text-muted-foreground italic select-none"
          title={t("Admin.Users.cannotDemoteSelf")}
        >
          ({t("Admin.Users.you")})
        </span>
      )}
      {saving && <span className="text-xs text-muted-foreground animate-pulse">…</span>}
    </div>
  );
}

export function createCustomerColumns(opts: { t: (k: any) => string }): Column<AdminUser>[] {
  const { t } = opts;
  return [
    {
      key: "customer",
      header: t("Admin.Users.columnCustomer"),
      cell: (u) => (
        <div>
          <div className="font-medium text-foreground">{u.full_name || t("Admin.Users.noName")}</div>
          <div className="text-xs text-muted-foreground font-mono">{u.phone}</div>
        </div>
      ),
    },
    {
      key: "orders",
      header: t("Admin.Users.columnOrders"),
      align: "right",
      cell: (u) => u.order_count > 0 ? (
        <Link href={`/admin/orders?q=${encodeURIComponent(u.phone)}`} className="inline-flex min-h-11 min-w-11 items-center justify-end px-2 -mr-2 text-brand hover:underline font-medium md:min-h-0 md:min-w-0 md:px-0 md:mr-0">
          {u.order_count}
        </Link>
      ) : <span className="text-muted-foreground">0</span>,
    },
    {
      key: "joined",
      header: t("Admin.Users.columnJoined"),
      className: "text-xs text-muted-foreground",
      cell: (u) => formatDate(u.created_at),
    },
  ];
}

export function createUsersColumns(opts: {
  t: (k: any) => string;
  callerId: string | null;
  roleOverrides: Record<string, StoreRole>;
  roleSaving: string | null;
  onRoleChange: (u: AdminUser, r: AssignableRole) => void;
  inviteSending: string | null;
  onResendInvite: (u: AdminUser) => void;
}): Column<AdminUser>[] {
  const { t, callerId, roleOverrides, roleSaving, onRoleChange, inviteSending, onResendInvite } = opts;
  return [
    {
      key: "customer",
      header: t("Admin.Users.columnCustomer"),
      cell: (u) => (
        <div>
          <div className="font-medium text-foreground">{u.full_name || t("Admin.Users.noName")}</div>
          <div className="text-xs text-muted-foreground font-mono">{u.phone}</div>
        </div>
      ),
    },
    {
      key: "orders",
      header: t("Admin.Users.columnOrders"),
      align: "right",
      cell: (u) => u.order_count > 0 ? (
        <Link href={`/admin/orders?q=${encodeURIComponent(u.phone)}`} className="inline-flex min-h-11 min-w-11 items-center justify-end px-2 -mr-2 text-brand hover:underline font-medium md:min-h-0 md:min-w-0 md:px-0 md:mr-0">
          {u.order_count}
        </Link>
      ) : <span className="text-muted-foreground">0</span>,
    },
    {
      key: "joined",
      header: t("Admin.Users.columnJoined"),
      className: "text-xs text-muted-foreground",
      cell: (u) => formatDate(u.created_at),
    },
    {
      key: "role",
      header: t("Admin.Users.columnRole"),
      cell: (u) => <UserRoleBadge role={roleOverrides[u.id] ?? u.role} />,
    },
    {
      key: "signin",
      header: t("Admin.Users.columnSignIn"),
      cell: (u) => (
        <TeamActivationCell user={u} t={t} sending={inviteSending === u.id} onResend={onResendInvite} />
      ),
    },
    {
      key: "actions",
      header: t("Admin.Users.columnActions"),
      align: "right",
      cell: (u) => (
        <UserRoleControl
          userId={u.id}
          role={roleOverrides[u.id] ?? u.role}
          callerId={callerId}
          saving={roleSaving === u.id}
          onChangeRole={(r) => onRoleChange(u, r)}
        />
      ),
    },
  ];
}
