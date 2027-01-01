import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useCallback, useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Plus, Pencil, Trash2, X } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { useRevealOnOpen } from "@/lib/hooks/useRevealOnOpen";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { useSearch } from "wouter";
import { formatDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { dateOnlyToBakuEndOfDayIso } from "@workspace/common";
import type { TranslationKey } from "@/lib/i18n/messages";
import { Badge } from "@/components/ui/badge";
import { formatAzn } from "@/lib/format-money";

import { dButtonVariants } from "@/components/ui/button";
import { controlVariantsD } from "@/components/ui/input";
interface Coupon {
  id: string; code: string; description: string | null;
  discount_type: "percentage" | "fixed"; discount_value: number;
  min_order_amount: number | null; max_uses: number | null;
  max_uses_per_user?: number | null; scope?: string; scope_ids?: string[] | null;
  starts_at?: string | null;
  used_count: number; is_active: boolean; expires_at: string | null;
}

const EMPTY = { code: "", description: "", discount_type: "percentage" as "percentage" | "fixed", discount_value: 10, min_order_amount: null as number | null, max_uses: null as number | null, is_active: true, expires_at: null as string | null };

/**
 * Convert a date-only `YYYY-MM-DD` expiry value to end-of-day Asia/Baku (`23:59:59.999+04:00`).
 * An invalid date is passed through: the API answers 400 and the form shows its message.
 */
export function toCouponEndOfDayIso(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const endOfDay = dateOnlyToBakuEndOfDayIso(trimmed);
  if (endOfDay) return endOfDay;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

/** The message key of the first problem in the form, or null when it is fine. */
export function validateCouponForm(form: typeof EMPTY): TranslationKey | null {
  if (!Number.isFinite(form.discount_value) || form.discount_value <= 0) {
    return "Admin.Coupons.errDiscountValue";
  }
  if (form.discount_type === "percentage" && form.discount_value > 100) {
    return "Admin.Coupons.errPercentMax";
  }
  if (form.min_order_amount !== null && (!Number.isFinite(form.min_order_amount) || form.min_order_amount < 0)) {
    return "Admin.Coupons.errMinOrder";
  }
  if (form.max_uses !== null && (!Number.isInteger(form.max_uses) || form.max_uses <= 0)) {
    return "Admin.Coupons.errMaxUses";
  }
  return null;
}

/** True when the coupon's expiry moment is already behind us (the date-only value counts to the end of that Baku day). */
export function isCouponExpired(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const iso = dateOnlyToBakuEndOfDayIso(expiresAt) ?? expiresAt;
  return new Date(iso).getTime() <= Date.now();
}

const PAGE_SIZE = 25;

export default function AdminCouponsPage() {
  const { t } = useI18n();
  // #541: the list needs coupons.view; create, edit, toggle and delete coupons.manage.
  const canManage = useAdminRole().can("coupons.manage");
  const rawSearch = useSearch();
  const [showForm, setShowForm] = useState(false);
  const formReveal = useRevealOnOpen<HTMLFormElement>();
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [form, setForm] = useState<typeof EMPTY>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialogProps } = useConfirm();

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (args.search.trim()) ps.set("q", args.search.trim());
      const res = await adminFetch(`${apiUrl("/admin/coupons")}?${ps.toString()}`, {
        signal: args.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        return { rows: data as Coupon[], count: data.length };
      }
      return {
        rows: (data?.items ?? []) as Coupon[],
        count: typeof data?.total === "number" ? data.total : 0,
      };
    },
    [],
  );

  const {
    rows: coupons,
    loading,
    error: listError,
    refetch,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<Coupon>({
    fetcher,
    basePath: "/admin/coupons",
    pageSize: PAGE_SIZE,
  });

  const openNew = () => { setEditing(null); setForm(EMPTY); setError(null); setShowForm(true); formReveal.reveal(); };
  const openEdit = (c: Coupon) => {
    setEditing(c);
    setError(null);
    setForm({ code: c.code, description: c.description ?? "", discount_type: c.discount_type, discount_value: c.discount_value, min_order_amount: c.min_order_amount, max_uses: c.max_uses, is_active: c.is_active, expires_at: c.expires_at ? c.expires_at.split("T")[0] : null });
    setShowForm(true);
    formReveal.reveal();
  };

  const handleSave = async () => {
    if (!form.code.trim() || saving) return;
    const validationError = validateCouponForm(form);
    if (validationError) {
      setError(t(validationError));
      return;
    }
    setSaving(true);
    setError(null);
    const body = { ...form, expires_at: toCouponEndOfDayIso(form.expires_at) };
    try {
      if (editing) {
        const res = await adminFetch(apiUrl(`/admin/coupons/${editing.id}`), { method: "PATCH", body: JSON.stringify(body) });
        if (!res.ok) {
          setError(res.status === 409 ? t("Admin.Coupons.errDuplicate") : t("Admin.Common.error"));
          return;
        }
        refetch();
      } else {
        const res = await adminFetch(apiUrl("/admin/coupons"), { method: "POST", body: JSON.stringify(body) });
        if (!res.ok) {
          setError(res.status === 409 ? t("Admin.Coupons.errDuplicate") : t("Admin.Common.error"));
          return;
        }
        const data: { id?: string } = await res.json();
        if (!data.id) {
          setError(t("Admin.Common.error"));
          return;
        }
        refetch();
      }
      setShowForm(false);
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setSaving(false);
    }
  };

  const performDelete = async (id: string) => {
    setError(null);
    setDeletingId(id);
    try {
      const res = await adminFetch(apiUrl(`/admin/coupons/${id}`), { method: "DELETE" });
      if (!res.ok) {
        setError(res.status === 409 ? t("Admin.Coupons.errInUse") : t("Admin.Common.error"));
        return;
      }
      refetch();
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setDeletingId(null);
    }
  };

  const handleDelete = (c: Coupon) => {
    confirm({
      title: t("Admin.Common.delete"),
      message: `${t("Admin.Common.delete")} ${c.code}?`,
      destructive: true,
      onConfirm: () => {
        void performDelete(c.id);
      },
    });
  };

  const toggleActive = async (c: Coupon) => {
    setError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/coupons/${c.id}`), {
        method: "PATCH",
        body: JSON.stringify({ is_active: !c.is_active }),
      });
      if (!res.ok) {
        setError(t("Admin.Common.error"));
        return;
      }
      refetch();
    } catch {
      setError(t("Admin.Common.networkError"));
    }
  };

  const columns: Column<Coupon>[] = [
    {
      key: "code",
      header: t("Admin.Coupons.columnCode"),
      className: "font-mono font-medium",
      cell: (c) => c.code,
    },
    {
      key: "discount",
      header: t("Admin.Coupons.columnDiscount"),
      cell: (c) => (
        <>
          {c.discount_type === "percentage" ? `${c.discount_value}%` : `${c.discount_value} AZN`}
          {c.description && <span className="text-xs text-muted-foreground ml-2">{c.description}</span>}
        </>
      ),
    },
    {
      key: "used",
      header: t("Admin.Coupons.columnUsed"),
      align: "right",
      cell: (c) => `${c.used_count} / ${c.max_uses ?? t("Admin.Coupons.unlimited")}`,
    },
    {
      key: "expires",
      header: t("Admin.Coupons.columnExpires"),
      className: "text-muted-foreground text-xs",
      cell: (c) => (c.expires_at ? formatDate(c.expires_at) : t("Admin.Coupons.expiresNever")),
    },
    {
      key: "status",
      header: t("Admin.Coupons.columnStatus"),
      cell: (c) => {
        const expired = c.is_active && isCouponExpired(c.expires_at);
        return (
          <button
            type="button"
            aria-pressed={c.is_active}
            onClick={() => toggleActive(c)}
            disabled={!canManage}
            className="inline-flex items-center"
          >
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium transition ${c.is_active && !expired ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
              {expired ? t("Admin.Coupons.statusExpired") : c.is_active ? t("Admin.Coupons.statusActive") : t("Admin.Coupons.statusInactive")}
            </span>
          </button>
        );
      },
    },
    {
      key: "actions",
      header: t("Admin.Coupons.columnActions"),
      align: "right",
      cell: (c) => !canManage ? null : (
        <div className="flex items-center justify-end gap-1">
          <button type="button" aria-label={t("Admin.Common.edit")} onClick={() => openEdit(c)} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition md:min-h-8 md:min-w-8"><Pencil size={13} /></button>
          <button type="button" aria-label={t("Admin.Common.delete")} disabled={deletingId === c.id} onClick={() => handleDelete(c)} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition disabled:opacity-50 md:min-h-8 md:min-w-8"><Trash2 size={13} /></button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Coupons.title")}
      />
      {error && (
        <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">
          {error}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {canManage && <button type="button" onClick={openNew} className={dButtonVariants()}>
          <Plus size={16} /> {t("Admin.Coupons.newCoupon")}
        </button>}
        <SearchInput value={searchInput} onChange={setSearchInput} debounceMs={0} />
      </div>

      {showForm && (
        <form
          ref={formReveal.ref}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
          className="scroll-mt-20 rounded-2xl border border-border bg-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{editing ? t("Admin.Coupons.editCoupon") : t("Admin.Coupons.newCoupon")}</h3>
            <button type="button" onClick={() => { setShowForm(false); setError(null); }} aria-label={t("Admin.Common.cancel")} className="text-muted-foreground hover:text-foreground"><X size={16} aria-hidden="true" /></button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <F id="coupon-code" name="code" label={t("Admin.Coupons.labelCode")} value={form.code} onChange={(v) => setForm((f) => ({ ...f, code: v.toUpperCase() }))} placeholder={t("Admin.Coupons.placeholderCode")} required autoCorrect="off" autoCapitalize="characters" spellCheck={false} />
            <F id="coupon-description" name="description" label={t("Admin.Coupons.labelDescription")} value={form.description ?? ""} onChange={(v) => setForm((f) => ({ ...f, description: v }))} placeholder={t("Admin.Coupons.placeholderDescription")} />
            <div>
              <label htmlFor="coupon-discount-type" className="block text-xs text-muted-foreground mb-1">{t("Admin.Coupons.labelType")}</label>
              <select id="coupon-discount-type" name="discount_type" value={form.discount_type} onChange={(e) => setForm((f) => ({ ...f, discount_type: e.target.value as "percentage" | "fixed" }))}
                className={cn(controlVariantsD(), "w-full")}>
                <option value="percentage">{t("Admin.Coupons.typePercentage")}</option>
                <option value="fixed">{t("Admin.Coupons.typeFixed")}</option>
              </select>
            </div>
            <N id="coupon-discount-value" name="discount_value" label={form.discount_type === "percentage" ? t("Admin.Coupons.labelDiscountPercent") : t("Admin.Coupons.labelDiscountFixed")} value={form.discount_value} max={form.discount_type === "percentage" ? 100 : undefined} onChange={(v) => setForm((f) => ({ ...f, discount_value: v }))} />
            <N id="coupon-min-order" name="min_order_amount" label={t("Admin.Coupons.labelMinOrder")} value={form.min_order_amount ?? 0} onChange={(v) => setForm((f) => ({ ...f, min_order_amount: v || null }))} />
            <N id="coupon-max-uses" name="max_uses" label={t("Admin.Coupons.labelMaxUses")} value={form.max_uses ?? 0} step={1} onChange={(v) => setForm((f) => ({ ...f, max_uses: v || null }))} />
            <div>
              <label htmlFor="coupon-expires-at" className="block text-xs text-muted-foreground mb-1">{t("Admin.Coupons.labelExpires")}</label>
              <input id="coupon-expires-at" name="expires_at" type="date" value={form.expires_at ?? ""} onChange={(e) => setForm((f) => ({ ...f, expires_at: e.target.value || null }))}
                className={cn(controlVariantsD(), "w-full")} />
              {isCouponExpired(form.expires_at) && (
                <p role="status" className="mt-1 text-xs text-warning">{t("Admin.Coupons.expiredWarning")}</p>
              )}
            </div>
            <div className="flex items-center gap-2 mt-5">
              <input type="checkbox" id="is_active" name="is_active" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4" />
              <label htmlFor="is_active" className="text-sm">{t("Admin.Coupons.labelActive")}</label>
            </div>
          </div>
          <button type="submit" disabled={saving}
            className={dButtonVariants()}>
            {saving ? t("Admin.Common.saving") : t("Admin.Coupons.saveCoupon")}
          </button>
        </form>
      )}

      <DataTable<Coupon>
        columns={columns}
        rows={coupons}
        loading={loading}
        error={listError}
        onRetry={refetch}
        getRowKey={(c) => c.id}
        mobileRow={(c) => {
          const expired = c.is_active && isCouponExpired(c.expires_at);
          return {
            title: c.code,
            amount: c.discount_type === "percentage" ? `${c.discount_value}%` : formatAzn(c.discount_value),
            onOpen: canManage ? () => openEdit(c) : undefined,
            aside: (
              <Badge variant={c.is_active && !expired ? "success" : "info"}>
                {expired ? t("Admin.Coupons.statusExpired") : c.is_active ? t("Admin.Coupons.statusActive") : t("Admin.Coupons.statusInactive")}
              </Badge>
            ),
            meta: [
              c.description,
              `${t("Admin.Coupons.columnUsed")}: ${c.used_count} / ${c.max_uses ?? t("Admin.Coupons.unlimited")}`,
              `${t("Admin.Coupons.columnExpires")}: ${c.expires_at ? formatDate(c.expires_at) : t("Admin.Coupons.expiresNever")}`,
            ],
            actionsTitle: c.code,
            actions: canManage ? [
              { label: t("Admin.Common.edit"), onSelect: () => openEdit(c) },
              { label: c.is_active ? t("Admin.Coupons.turnOff") : t("Admin.Coupons.turnOn"), onSelect: () => toggleActive(c) },
              { label: t("Admin.Common.delete"), onSelect: () => handleDelete(c), danger: true, disabled: deletingId === c.id },
            ] : undefined,
          };
        }}
        empty={<TableEmptyState colSpan={6} message={t("Admin.Coupons.emptyState")} />}
      />
      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={(p) => buildAdminListHref("/admin/coupons", rawSearch, { page: p })}
      />
      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Common.delete")} cancelLabel={t("Admin.Common.cancel")} />
    </div>
  );
}

function F({
  id,
  name,
  label,
  value,
  onChange,
  placeholder,
  required,
  autoCorrect,
  autoCapitalize,
  spellCheck,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  autoCorrect?: string;
  autoCapitalize?: string;
  spellCheck?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-muted-foreground mb-1">{label}</label>
      <input
        id={id}
        name={name}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        autoCorrect={autoCorrect}
        autoCapitalize={autoCapitalize}
        spellCheck={spellCheck}
        className={cn(controlVariantsD(), "w-full")}
      />
    </div>
  );
}
function N({ id, name, label, value, max, step = "any", onChange }: { id: string; name: string; label: string; value: number; max?: number; step?: number | "any"; onChange: (v: number) => void }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-muted-foreground mb-1">{label}</label>
      <input
        id={id}
        name={name}
        type="number"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        className={cn(controlVariantsD(), "w-full")}
      />
    </div>
  );
}
