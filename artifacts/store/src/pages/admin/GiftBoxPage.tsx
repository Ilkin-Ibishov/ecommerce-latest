import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { GiftBoxForm } from "@/components/admin/gift-boxes/GiftBoxForm";
import { BatchCard } from "@/components/admin/gift-boxes/BatchCard";
import { OwnerBoxTools } from "@/components/admin/gift-boxes/OwnerBoxTools";
import { draftBody, draftFromDetail, giftBoxError, money, type GiftBoxDetail, type GiftBoxDraft } from "@/lib/gift-boxes";

// One gift box (S13 AC 2-9): its parts, what they cost bought one by one, how many boxes the free parts
// make, open batches, and the owner's edit, plan and break actions.
export default function GiftBoxPage({ id }: { id: string }) {
  const { t } = useI18n();
  const { isAdmin: isOwner } = useAdminRole();
  const { confirm, dialogProps } = useConfirm();
  const [box, setBox] = useState<GiftBoxDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<GiftBoxDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBox(await adminJson<GiftBoxDetail>(apiUrl(`/admin/gift-boxes/${id}`)));
      setLoadError(null);
    } catch (e) {
      setLoadError(giftBoxError(e, t));
    }
  }, [id, t]);
  useEffect(() => { void load(); }, [load]);

  const ask = (title: string, message: string, run: () => Promise<void>) =>
    confirm({ title, message, destructive: true, onConfirm: () => void run() });

  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    setError(null);
    try {
      await adminJson(apiUrl(`/admin/gift-boxes/${id}`), { method: "PUT", body: JSON.stringify(draftBody(draft)) });
      setDraft(null);
      await load();
    } catch (e) {
      setError(giftBoxError(e, t));
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <p role="alert" className="text-sm text-destructive">{loadError}</p>;
  if (!box) return <p className="text-sm text-muted-foreground py-6">{t("Admin.Common.loading")}</p>;
  const partsLocked = box.on_hand > 0 || box.batches.length > 0;

  return (
    <div className="space-y-5">
      <Link href="/admin/gift-boxes" className="text-sm text-foreground underline underline-offset-2">{t("Admin.GiftBoxes.back")}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[32px]">{box.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {[box.sku, box.barcode, `${money(box.price)} AZN`, t("Admin.GiftBoxes.onHand").replace("{n}", String(box.on_hand))].filter(Boolean).join(" · ")}
          </p>
          {isOwner && box.avg_cost != null && (
            <p className="text-sm text-muted-foreground">{t("Admin.GiftBoxes.avgCost").replace("{n}", money(box.avg_cost))}</p>
          )}
        </div>
        {isOwner && !draft && (
          <button type="button" onClick={() => { setError(null); setDraft(draftFromDetail(box)); }}
            className="rounded-lg bg-muted px-3 py-2 text-sm">{t("Admin.GiftBoxes.edit")}</button>
        )}
      </div>

      {draft && (
        <GiftBoxForm draft={draft} onChange={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)}
          saving={saving} error={error} partsLocked={partsLocked} />
      )}

      <section aria-labelledby="gb-parts-title" className="space-y-2">
        <h2 id="gb-parts-title" className="font-medium">{t("Admin.GiftBoxes.parts")}</h2>
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {box.parts.map((p) => (
            <li key={p.line_no} className="flex flex-wrap justify-between gap-2 p-3">
              <span>{p.title}{p.sku ? ` (${p.sku})` : ""} × {p.quantity}</span>
              <span className="text-muted-foreground">
                {money(p.price)} AZN{p.available != null ? ` · ${p.available}` : ""}
                {isOwner && p.avg_cost != null ? ` · ${t("Admin.GiftBoxes.avgCost").replace("{n}", money(p.avg_cost))}` : ""}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-sm">
          {t("Admin.GiftBoxes.boughtSeparately").replace("{n}", money(box.bought_separately))}
          {box.saving > 0 ? ` · ${t("Admin.GiftBoxes.saving_amount").replace("{n}", money(box.saving))}` : ""}
        </p>
        {box.max_boxes != null && <p className="text-sm">{t("Admin.GiftBoxes.maxBoxes").replace("{n}", String(box.max_boxes))}</p>}
      </section>

      {isOwner && <OwnerBoxTools box={box} ask={ask} done={load} />}

      {box.batches.map((b) => (
        <BatchCard key={b.id} batch={b} parts={box.parts} isOwner={isOwner} ask={ask} done={load} />
      ))}

      <ConfirmDialog {...dialogProps} confirmLabel={t("Admin.Common.confirm")} cancelLabel={t("Admin.Common.cancel")} />
    </div>
  );
}
