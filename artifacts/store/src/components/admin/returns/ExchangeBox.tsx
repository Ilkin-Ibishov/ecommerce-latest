import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { ReturnRefunds } from "@/components/admin/returns/ReturnRefunds";
import { returnError, type ReturnRefund } from "@/lib/returns";

// #349 (rules §5): an exchange where no money goes out needs no approval. The seller rings up the new sale at the till,
// then names it here; the waiting return posts at once when that sale takes at least `needs`, paid the same way.
export function ExchangeBox({ returnId, needs, onDone }: { returnId: string; needs: ReturnRefund[]; onDone: () => void }) {
  const { t } = useI18n();
  const [saleNumber, setSaleNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(saleNumber.replace(/^#/, "").trim());
  const valid = Number.isInteger(n) && n > 0;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminJson(apiUrl(`/admin/returns/${returnId}/exchange`), {
        method: "POST",
        body: JSON.stringify({ sale_number: n }),
      });
      onDone();
    } catch (e) {
      setError(returnError(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-4 md:p-6" data-testid="exchange-box">
      <p className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Returns.exchangeTitle")}</p>
      <p className="text-sm text-muted-foreground">{t("Admin.Returns.exchangeHint")}</p>
      <ReturnRefunds refunds={needs} feeRefund={0} />
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("Admin.Returns.exchangeSale")} className="min-w-40">
          <Input inputMode="numeric" value={saleNumber} onChange={(e) => setSaleNumber(e.target.value)} />
        </Field>
        <Button type="button" disabled={busy || !valid} onClick={() => void submit()}>
          {t("Admin.Returns.exchangeSubmit")}
        </Button>
      </div>
    </div>
  );
}
