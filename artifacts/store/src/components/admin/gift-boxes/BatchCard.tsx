import { useRef, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { giftBoxError, type GiftBoxBatch, type GiftBoxPart } from "@/lib/gift-boxes";

// One open assembly batch (S13 AC 5-8). stock.manage confirms boxes ready and writes off a damaged part;
// stock.adjust closes or cancels (#541). ask() is the page's confirm dialog; done() reloads the box.
export function BatchCard({ batch, parts, canConfirm, canClose, ask, done }: {
  batch: GiftBoxBatch;
  parts: GiftBoxPart[];
  /** #541: confirming boxes and recording a damaged part need stock.manage. */
  canConfirm: boolean;
  /** Closing or cancelling a batch needs stock.adjust. */
  canClose: boolean;
  ask: (title: string, message: string, run: () => Promise<void>) => void;
  done: () => Promise<void>;
}) {
  const { t } = useI18n();
  const stocked = parts.filter((p) => p.track_stock);
  const [boxes, setBoxes] = useState("1");
  const [part, setPart] = useState(stocked[0]?.variant_id ?? "");
  const [qty, setQty] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `batch-${batch.id}`;
  const field = "w-20 rounded border border-border bg-background px-2 py-1.5 text-right";

  // One key per intended confirm: a retry after a lost answer or an error sends the same key, so the server
  // counts the boxes once. A new count, or a confirm that went through, starts a new key.
  const pendingConfirm = useRef<{ key: string; boxes: number } | null>(null);

  const run = async (path: string, body?: unknown, onDone?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await adminJson(apiUrl(`/admin/assembly-batches/${batch.id}/${path}`), { method: "POST", body: JSON.stringify(body ?? {}) });
      onDone?.();
      await done();
    } catch (e) {
      setError(giftBoxError(e, t));
    } finally {
      setBusy(false);
    }
  };
  const confirmReady = () => {
    const n = Number(boxes);
    if (pendingConfirm.current?.boxes !== n) pendingConfirm.current = { key: crypto.randomUUID(), boxes: n };
    return run("confirm", { boxes: n, idempotency_key: pendingConfirm.current.key }, () => { pendingConfirm.current = null; });
  };
  const damage = () => run("damage", { variant_id: part, quantity: Number(qty) });

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-border p-4">
      <div>
        <h3 id={`${id}-title`} className="font-medium">{t("Admin.GiftBoxes.batchTitle").replace("{n}", batch.batch_number)}</h3>
        <p className="text-sm text-muted-foreground">
          {t("Admin.GiftBoxes.batchProgress").replace("{planned}", String(batch.planned)).replace("{confirmed}", String(batch.confirmed))
            .replace("{lost}", String(batch.lost)).replace("{possible}", String(batch.possible))}
          {batch.ready_by ? ` · ${t("Admin.GiftBoxes.readyBy")}: ${batch.ready_by}` : ""}
        </p>
        {batch.note && <p className="text-sm">{batch.note}</p>}
      </div>

      {canConfirm && <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!busy) void confirmReady(); }}>
        <label htmlFor={`${id}-boxes`} className="text-sm">{t("Admin.GiftBoxes.confirmCount")}
          <input id={`${id}-boxes`} required type="number" inputMode="numeric" min="1" max={Math.max(1, batch.possible)} step="1"
            value={boxes} onChange={(e) => setBoxes(e.target.value)} className={`mt-1 block ${field}`} />
        </label>
        <button type="submit" disabled={busy || batch.possible < 1 || !(Number(boxes) >= 1)}
          className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{t("Admin.GiftBoxes.confirm")}</button>
      </form>}

      {canConfirm && stocked.length > 0 && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!busy) void damage(); }}>
          <label htmlFor={`${id}-part`} className="text-sm">{t("Admin.GiftBoxes.damagePart")}
            <select id={`${id}-part`} value={part} onChange={(e) => setPart(e.target.value)}
              className="mt-1 block rounded border border-border bg-background px-2 py-1.5">
              {stocked.map((p) => <option key={p.variant_id} value={p.variant_id}>{p.title}</option>)}
            </select>
          </label>
          <label htmlFor={`${id}-qty`} className="text-sm">{t("Admin.GiftBoxes.damageQty")}
            <input id={`${id}-qty`} required type="number" inputMode="numeric" min="1" step="1" value={qty}
              onChange={(e) => setQty(e.target.value)} className={`mt-1 block ${field}`} />
          </label>
          <button type="submit" disabled={busy || !part || !(Number(qty) >= 1)}
            className="rounded-lg bg-muted px-3 py-2 text-sm disabled:opacity-50">{t("Admin.GiftBoxes.damage")}</button>
        </form>
      )}

      {canClose && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className="rounded-lg bg-muted px-3 py-2 text-sm disabled:opacity-50"
            onClick={() => ask(t("Admin.GiftBoxes.closeBatch"), t("Admin.GiftBoxes.closeConfirm"), () => run("close"))}>
            {t("Admin.GiftBoxes.closeBatch")}
          </button>
          {batch.confirmed === 0 && (
            <button type="button" disabled={busy} className="rounded-lg px-3 py-2 text-sm text-destructive underline disabled:opacity-50"
              onClick={() => ask(t("Admin.GiftBoxes.cancelBatch"), t("Admin.GiftBoxes.cancelConfirm"), () => run("cancel"))}>
              {t("Admin.GiftBoxes.cancelBatch")}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
