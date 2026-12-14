import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { giftBoxError, money, type GiftBoxDetail } from "@/lib/gift-boxes";

// The owner's two box actions (S13 AC 4 and 9): plan a batch, which holds its parts at once, and break
// boxes back into parts. ask() is the page's confirm dialog; done() reloads the box.
export function OwnerBoxTools({ box, ask, done }: {
  box: GiftBoxDetail;
  ask: (title: string, message: string, run: () => Promise<void>) => void;
  done: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [planned, setPlanned] = useState("1");
  const [readyBy, setReadyBy] = useState("");
  const [note, setNote] = useState("");
  const [count, setCount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const field = "mt-1 block rounded border border-border bg-background px-2 py-1.5";

  const call = async (path: string, body: unknown, after?: (out: unknown) => void) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const out = await adminJson(apiUrl(`/admin/gift-boxes/${box.id}/${path}`), { method: "POST", body: JSON.stringify(body) });
      after?.(out);
      await done();
    } catch (e) {
      setError(giftBoxError(e, t));
    } finally {
      setBusy(false);
    }
  };

  const plan = () => call("batches", { planned: Number(planned), ready_by: readyBy || null, note: note.trim() || null }, () => {
    setPlanned("1");
    setNote("");
  });
  const breakBoxes = () => call("break", { boxes: Number(count) }, (out) => {
    const loss = (out as { loss?: number } | null)?.loss ?? 0;
    setNotice(t("Admin.GiftBoxes.breakDone").replace("{n}", money(loss)));
  });

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form aria-labelledby="gb-plan-title" className="space-y-2 rounded-xl border border-border p-4"
        onSubmit={(e) => { e.preventDefault(); if (!busy) void plan(); }}>
        <h2 id="gb-plan-title" className="font-medium">{t("Admin.GiftBoxes.planTitle")}</h2>
        <div className="flex flex-wrap gap-3">
          <label htmlFor="gb-planned" className="text-sm">{t("Admin.GiftBoxes.planned")}
            <input id="gb-planned" required type="number" inputMode="numeric" min="1" max="10000" step="1" value={planned}
              onChange={(e) => setPlanned(e.target.value)} className={`${field} w-24 text-right`} />
          </label>
          <label htmlFor="gb-ready" className="text-sm">{t("Admin.GiftBoxes.readyBy")}
            <input id="gb-ready" type="date" value={readyBy} onChange={(e) => setReadyBy(e.target.value)} className={field} />
          </label>
        </div>
        <label htmlFor="gb-note" className="block text-sm">{t("Admin.GiftBoxes.note")}
          <input id="gb-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} w-full`} />
        </label>
        <button type="submit" disabled={busy || !(Number(planned) >= 1)}
          className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{t("Admin.GiftBoxes.plan")}</button>
      </form>

      <form aria-labelledby="gb-break-title" className="space-y-2 rounded-xl border border-border p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          ask(t("Admin.GiftBoxes.breakTitle"), t("Admin.GiftBoxes.breakConfirm").replace("{n}", count), breakBoxes);
        }}>
        <h2 id="gb-break-title" className="font-medium">{t("Admin.GiftBoxes.breakTitle")}</h2>
        <label htmlFor="gb-break" className="text-sm">{t("Admin.GiftBoxes.breakCount")}
          <input id="gb-break" required type="number" inputMode="numeric" min="1" max={Math.max(1, box.on_hand)} step="1" value={count}
            onChange={(e) => setCount(e.target.value)} className={`${field} w-24 text-right`} />
        </label>
        <button type="submit" disabled={busy || box.on_hand < 1 || !(Number(count) >= 1)}
          className="rounded-lg bg-muted px-3 py-2 text-sm disabled:opacity-50">{t("Admin.GiftBoxes.breakAction")}</button>
      </form>

      {error && <p role="alert" className="text-sm text-destructive md:col-span-2">{error}</p>}
      {notice && <p role="status" className="text-sm md:col-span-2">{notice}</p>}
    </div>
  );
}
