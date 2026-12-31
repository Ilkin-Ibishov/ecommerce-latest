import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { adminJson } from "@/lib/admin-fetch";
import { apiFetch } from "@/lib/api-client";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { formatAzn } from "@/lib/format-money";
import { invalidateSettingsCache } from "@/lib/settings/context";
import type { GiftWrap } from "@/lib/gift-wrap";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Button } from "@/components/ui/button";

type ProductHit = { id: string; slug: string; status?: string; product_translations?: Array<{ lang_code: string; title: string }> };

/**
 * #913: the packaging of gift orders. The owner picks one product; its active variants are the choices the buyer sees
 * in the checkout (price 0 allowed for an untracked variant). Saved in store_settings recipient_wrap_product_id; the
 * preview is the storefront's own list (GET /site-settings gift.wrap), so it shows what buyers get.
 */
export function GiftWrapSetting() {
  const { t, locale } = useI18n();
  const [wrap, setWrap] = useState<GiftWrap | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    try {
      const res = await apiFetch("/site-settings", { cache: "no-store" });
      const body = res.ok ? await res.json() as { gift?: { wrap?: GiftWrap | null } } : null;
      setWrap(body?.gift?.wrap ?? null);
    } catch { setWrap(null); }
  }, []);
  useEffect(() => { void loadPreview(); }, [loadPreview]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setHits([]); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      adminJson<{ products: ProductHit[] }>(apiUrl(`/admin/products?q=${encodeURIComponent(q)}&pageSize=8`))
        .then((r) => { if (!cancelled) setHits(r?.products ?? []); })
        .catch(() => { if (!cancelled) setHits([]); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  const save = async (productId: string) => {
    setSaving(true);
    setError(null);
    try {
      await adminJson(apiUrl("/admin/settings"), { method: "PATCH", body: JSON.stringify({ recipient_wrap_product_id: productId }) });
      invalidateSettingsCache();
      setQuery("");
      await loadPreview();
    } catch {
      setError(t("Admin.Common.error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-ink">{t("Admin.GiftOrders.wrapTitle")}</h3>
        <p className="text-xs text-muted-foreground">{t("Admin.GiftOrders.wrapHint")}</p>
      </div>

      {wrap ? (
        <div className="space-y-2 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-ink">{wrap.title}</span>
            <Link href={`/admin/products/${wrap.product_id}/edit`} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
              {t("Admin.GiftOrders.wrapEdit")}
            </Link>
          </div>
          <ul className="divide-y divide-border text-sm">
            {wrap.options.map((o) => (
              <li key={o.variant_id} className="flex justify-between gap-3 py-1.5">
                <span className="min-w-0 text-ink">{o.label}</span>
                <span className="tabular shrink-0 text-muted-foreground">{o.price === 0 ? t("Admin.GiftOrders.wrapFree") : formatAzn(o.price)}</span>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void save("")}>
            {t("Admin.GiftOrders.wrapRemove")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("Admin.GiftOrders.wrapNone")}</p>
      )}

      <Field id="gift-wrap-search" label={t(wrap ? "Admin.GiftOrders.wrapChange" : "Admin.GiftOrders.wrapSearch")}>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Admin.GiftOrders.wrapSearchPlaceholder")} autoComplete="off" />
      </Field>
      {hits.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border" aria-label={t("Admin.GiftOrders.wrapResults")}>
          {hits.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0 text-sm text-ink">
                {getTranslatedField(p.product_translations, locale, "title", p.slug)}
                {p.status === "hidden" && <span className="text-muted-foreground"> · {t("Admin.GiftOrders.wrapHidden")}</span>}
              </span>
              <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => void save(p.id)}>
                {t("Admin.GiftOrders.wrapPick")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
