import { Link } from "wouter";
import { ShieldCheck, UserCheck, User, Truck } from "lucide-react";
import type { Column } from "@/components/admin/DataTable";
import type { MobileRow } from "@/components/admin/MobileRows";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/format-date";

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
  // #542: the seller's store role (null for the owner, a courier or a customer).
  store_role?: { id: string; name: string } | null;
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

/** #943 A1: a customer on a phone: name, phone and orders in two lines; a customer with orders opens them. */
export function createCustomerMobileRow(opts: { t: (k: string) => string }): (u: AdminUser) => MobileRow {
  const { t } = opts;
  return (u) => ({
    title: u.full_name || t("Admin.Users.noName"),
    href: u.order_count > 0 ? `/admin/orders?q=${encodeURIComponent(u.phone)}` : undefined,
    meta: [u.phone, `${t("Admin.Users.columnOrders")}: ${u.order_count}`, formatDate(u.created_at)],
  });
}
