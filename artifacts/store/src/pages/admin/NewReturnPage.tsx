import { useCallback, useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminJson } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { ReturnForm } from "@/components/admin/returns/ReturnForm";
import { returnError, toSource, type ReturnSource } from "@/lib/returns";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What was typed: a receipt number (digits, with or without #) or a whole order id.
function queryOf(text: string): string | null {
  const v = text.trim().replace(/^#/, "");
  if (/^\d{1,12}$/.test(v)) return `sale_number=${Number(v)}`;
  if (UUID_RE.test(v)) return `order_id=${v.toLowerCase()}`;
  return null;
}

// S11 new return (AC 1-8, 11-12): find the till receipt or the order, pick the units that come back with a reason,
// see the money split, then record. ?sale=<number> or ?order=<id> opens it straight from the receipt or the order.
export default function NewReturnPage() {
  const { t } = useI18n();
  const search = new URLSearchParams(useSearch());
  const start = search.get("sale") ?? search.get("order") ?? "";
  const [text, setText] = useState(start);
  const [source, setSource] = useState<ReturnSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const find = useCallback(async (value: string) => {
    const q = queryOf(value);
    setSource(null);
    if (!q) {
      setError(t("Admin.Returns.lookupHint"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setSource(toSource(await adminJson<Record<string, unknown>>(`${apiUrl("/admin/returns/source")}?${q}`)));
    } catch (e) {
      setError(returnError(e, t));
    } finally {
      setBusy(false);
    }
  }, [t]);

  // The address the page opened with looks itself up; later searches go through the button.
  useEffect(() => {
    if (start) void find(start);
  }, [start, find]);

  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/admin/returns" className="text-sm text-muted-foreground hover:text-foreground">{t("Admin.Returns.back")}</Link>
      <h1 className="text-2xl font-bold">{t("Admin.Returns.newTitle")}</h1>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => { e.preventDefault(); void find(text); }}
      >
        <Field label={t("Admin.Returns.lookupLabel")} hint={t("Admin.Returns.lookupHint")} className="min-w-64 flex-1">
          <Input value={text} onChange={(e) => setText(e.target.value)} inputMode="text" autoComplete="off" />
        </Field>
        <Button type="submit" disabled={busy || !text.trim()}>{t("Admin.Returns.lookup")}</Button>
      </form>
      {error && <Notice tone="danger">{error}</Notice>}
      {source && <ReturnForm key={`${source.source}:${source.id}`} source={source} />}
    </div>
  );
}
