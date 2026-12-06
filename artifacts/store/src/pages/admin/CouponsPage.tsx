import { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, X } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";

interface Coupon {
  id: string; code: string; description: string | null;
  discount_type: "percentage" | "fixed"; discount_value: number;
  min_order_amount: number | null; max_uses: number | null;
  max_uses_per_user?: number | null; scope?: string; scope_ids?: string[] | null;
  starts_at?: string | null;
  used_count: number; is_active: boolean; expires_at: string | null;
}

const EMPTY = { code: "", description: "", discount_type: "percentage" as "percentage" | "fixed", discount_value: 10, min_order_amount: null as number | null, max_uses: null as number | null, is_active: true, expires_at: null as string | null };

/** Convert a date-only `YYYY-MM-DD` expiry value to end-of-day Asia/Baku (`23:59:59.999+04:00`). */
export function toCouponEndOfDayIso(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:59.999+04:00`).toISOString();
  }
  return new Date(trimmed).toISOString();
}

export function validateCouponForm(form: typeof EMPTY): string | null {
  if (!Number.isFinite(form.discount_value) || form.discount_value <= 0) {
    return "Discount value must be greater than 0";
  }
  if (form.discount_type === "percentage" && form.discount_value > 100) {
    return "Percentage discount cannot exceed 100%";
  }
  if (form.min_order_amount !== null && (!Number.isFinite(form.min_order_amount) || form.min_order_amount < 0)) {
    return "Minimum order amount cannot be negative";
  }
  if (form.max_uses !== null && (!Number.isInteger(form.max_uses) || form.max_uses <= 0)) {
    return "Max uses must be a positive whole number";
  }
  return null;
}

export default function AdminCouponsPage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [form, setForm] = useState<typeof EMPTY>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialogProps } = useConfirm();

  useEffect(() => {
    adminFetch(apiUrl("/admin/coupons"))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => setCoupons(data ?? []))
      .catch(() => setError(tRef.current("Admin.Common.networkError")))
      .finally(() => setLoading(false));
  }, []);

  const openNew = () => { setEditing(null); setForm(EMPTY); setError(null); setShowForm(true); };
  const openEdit = (c: Coupon) => {
    setEditing(c);
    setError(null);
    setForm({ code: c.code, description: c.description ?? "", discount_type: c.discount_type, discount_value: c.discount_value, min_order_amount: c.min_order_amount, max_uses: c.max_uses, is_active: c.is_active, expires_at: c.expires_at ? c.expires_at.split("T")[0] : null });
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.code.trim() || saving) return;
    const validationError = validateCouponForm(form);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError(null);
    const body = { ...form, expires_at: toCouponEndOfDayIso(form.expires_at) };
    try {
      if (editing) {
        const res = await adminFetch(apiUrl(`/admin/coupons/${editing.id}`), { method: "PATCH", body: JSON.stringify(body) });
        if (!res.ok) {
          const j: { error?: string } = await res.json().catch(() => ({}));
          setError(j.error ?? t("Admin.Common.networkError"));
          return;
        }
        setCoupons((prev) => prev.map((c) => c.id === editing.id ? { ...c, ...form, expires_at: body.expires_at } : c));
      } else {
        const res = await adminFetch(apiUrl("/admin/coupons"), { method: "POST", body: JSON.stringify(body) });
        if (!res.ok) {
          const j: { error?: string } = await res.json().catch(() => ({}));
          setError(j.error ?? t("Admin.Common.networkError"));
          return;
        }
        const data: { id?: string } = await res.json();
        if (!data.id) {
          setError(t("Admin.Common.error"));
          return;
        }
        setCoupons((prev) => [{ id: data.id!, used_count: 0, ...form, expires_at: body.expires_at }, ...prev]);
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
        const j: { error?: string } = await res.json().catch(() => ({}));
        setError(j.error ?? t("Admin.Common.networkError"));
        return;
      }
      setCoupons((prev) => prev.filter((c) => c.id !== id));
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
        const j: { error?: string } = await res.json().catch(() => ({}));
        setError(j.error ?? t("Admin.Common.networkError"));
        return;
      }
      setCoupons((prev) => prev.map((x) => x.id === c.id ? { ...x, is_active: !x.is_active } : x));
    } catch {
      setError(t("Admin.Common.networkError"));
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("Admin.Coupons.title")}</h1>
      {error && (
        <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg">
          {error}
        </div>
      )}
      <button type="button" onClick={openNew} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition">
        <Plus size={16} /> {t("Admin.Coupons.newCoupon")}
      </button>

      {showForm && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
          className="bg-card border border-border rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{editing ? t("Admin.Coupons.editCoupon") : t("Admin.Coupons.newCoupon")}</h3>
            <button type="button" onClick={() => setShowForm(false)} aria-label={t("Admin.Common.cancel")} className="text-muted-foreground hover:text-foreground"><X size={16} aria-hidden="true" /></button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <F id="coupon-code" name="code" label={t("Admin.Coupons.labelCode")} value={form.code} onChange={(v) => setForm((f) => ({ ...f, code: v.toUpperCase() }))} placeholder={t("Admin.Coupons.placeholderCode")} required autoCorrect="off" autoCapitalize="characters" spellCheck={false} />
            <F id="coupon-description" name="description" label={t("Admin.Coupons.labelDescription")} value={form.description ?? ""} onChange={(v) => setForm((f) => ({ ...f, description: v }))} placeholder={t("Admin.Coupons.placeholderDescription")} />
            <div>
              <label htmlFor="coupon-discount-type" className="block text-xs text-muted-foreground mb-1">{t("Admin.Coupons.labelType")}</label>
              <select id="coupon-discount-type" name="discount_type" value={form.discount_type} onChange={(e) => setForm((f) => ({ ...f, discount_type: e.target.value as "percentage" | "fixed" }))}
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring">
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
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
            </div>
            <div className="flex items-center gap-2 mt-5">
              <input type="checkbox" id="is_active" name="is_active" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4" />
              <label htmlFor="is_active" className="text-sm">{t("Admin.Coupons.labelActive")}</label>
            </div>
          </div>
          <button type="submit" disabled={saving}
            className="px-5 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition disabled:opacity-50">
            {saving ? t("Admin.Common.saving") : t("Admin.Coupons.saveCoupon")}
          </button>
        </form>
      )}

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="text-left px-4 py-3 font-medium">{t("Admin.Coupons.columnCode")}</th>
              <th className="text-left px-4 py-3 font-medium">{t("Admin.Coupons.columnDiscount")}</th>
              <th className="text-right px-4 py-3 font-medium">{t("Admin.Coupons.columnUsed")}</th>
              <th className="text-left px-4 py-3 font-medium">{t("Admin.Coupons.columnExpires")}</th>
              <th className="text-left px-4 py-3 font-medium">{t("Admin.Coupons.columnStatus")}</th>
              <th className="text-right px-4 py-3 font-medium">{t("Admin.Coupons.columnActions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">{t("Admin.Common.loading")}</td></tr>
            ) : coupons.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">{t("Admin.Coupons.emptyState")}</td></tr>
            ) : coupons.map((c) => (
              <tr key={c.id} className="border-b border-border/50 hover:bg-muted/20">
                <td className="px-4 py-3 font-mono font-medium">{c.code}</td>
                <td className="px-4 py-3">
                  {c.discount_type === "percentage" ? `${c.discount_value}%` : `${c.discount_value} AZN`}
                  {c.description && <span className="text-xs text-muted-foreground ml-2">{c.description}</span>}
                </td>
                <td className="px-4 py-3 text-right">{c.used_count} / {c.max_uses ?? t("Admin.Coupons.unlimited")}</td>
                <td className="px-4 py-3 text-muted-foreground text-xs">{c.expires_at ? new Date(c.expires_at).toLocaleDateString() : t("Admin.Coupons.expiresNever")}</td>
                <td className="px-4 py-3">
                  <button type="button" aria-pressed={c.is_active} onClick={() => toggleActive(c)}
                    className={`px-2 py-0.5 rounded-full text-xs font-medium transition ${c.is_active ? "bg-green-500/20 text-green-400" : "bg-muted text-muted-foreground"}`}>
                    {c.is_active ? t("Admin.Coupons.statusActive") : t("Admin.Coupons.statusInactive")}
                  </button>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" aria-label={t("Admin.Common.edit")} onClick={() => openEdit(c)} className="p-1.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition"><Pencil size={13} /></button>
                    <button type="button" aria-label={t("Admin.Common.delete")} disabled={deletingId === c.id} onClick={() => handleDelete(c)} className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition disabled:opacity-50"><Trash2 size={13} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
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
        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
    </div>
  );
}
