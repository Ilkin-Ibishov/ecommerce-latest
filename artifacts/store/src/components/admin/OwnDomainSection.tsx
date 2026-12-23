/**
 * The store's own domain, Pro only (S15, docs/rules/01-stores-and-accounts.md): add it, show the DNS records,
 * "Check" runs one check when pressed (nothing runs by itself), remove it.
 */
import { useCallback, useEffect, useState } from "react";
import type { OwnDomainDnsRecord, OwnDomainState } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useConfirm } from "@/lib/hooks/useConfirm";
import { formatDate } from "@/lib/format-date";
import { addDomain, checkDomain, loadDomain, refusal, removeDomain } from "@/lib/admin-plan";

import { fill } from "@/lib/i18n/fill";

/** A Check answer that needs the owner to fix something, not just wait (#415). */
const PROBLEM = new Set(["hosting_error", "hosting_add_failed", "hosting_not_configured"]);

function CopyValue({ value }: { value: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={() => navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {})}
    >
      {t(done ? "Admin.Domain.copied" : "Admin.Domain.copy")}
    </Button>
  );
}

export function OwnDomainSection({ allowed, until }: { allowed: boolean; until: string | null }) {
  const { t } = useI18n();
  const { confirm, dialogProps } = useConfirm();
  const [state, setState] = useState<OwnDomainState | null>(null);
  const [records, setRecords] = useState<OwnDomainDnsRecord[]>([]);
  const [hostname, setHostname] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "danger" | "success" | "warning"; text: string } | null>(null);
  const [loadError, setLoadError] = useState(false);

  const reload = useCallback(() => {
    setLoadError(false);
    loadDomain().then((d) => { setState(d); setRecords(d.records); }, () => setLoadError(true));
  }, []);
  useEffect(reload, [reload]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      const { code, body } = refusal(err);
      // A refused hostname says why (platform domain, reserved name); the plain "not valid" line covers the rest.
      const reason = code === "invalid_hostname" && typeof body.reason === "string" ? `Admin.Domain.error_${code}_${body.reason}` : "";
      const key = code ? `Admin.Domain.error_${code}` : "";
      const pick = [reason, key].find((k) => k && t(k as TranslationKey) !== k);
      const text = pick ? t(pick as TranslationKey) : t("Admin.Plan.actionFailed");
      setNote({ tone: "danger", text });
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return <Notice tone="danger" title={t("Admin.Domain.loadFailed")} action={<Button size="sm" variant="outline" onClick={reload}>{t("Admin.Plan.retry")}</Button>} />;
  }
  if (!state) return null;
  const domain = state.domain ?? null;
  if (!allowed && !domain) {
    return (
      <section className="space-y-2">
        <h2 className="text-base font-semibold">{t("Admin.Domain.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("Admin.Domain.proOnly")}</p>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="text-base font-semibold">{t("Admin.Domain.title")}</h2>
      {until && <p className="text-sm text-muted-foreground">{fill(t("Admin.Domain.until"), { date: formatDate(until) })}</p>}
      {note && <Notice tone={note.tone}>{note.text}</Notice>}

      {!domain ? (
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => { await addDomain(hostname.trim()); setHostname(""); reload(); });
          }}
        >
          <Field label={t("Admin.Domain.hostname")} hint={t("Admin.Domain.hostnameHint")} className="flex-1">
            <Input value={hostname} onChange={(e) => setHostname(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
          <Button type="submit" disabled={busy || !hostname.trim()}>{t("Admin.Domain.add")}</Button>
        </form>
      ) : (
        <>
          <p className="font-medium">{domain.hostname} · {domain.www}</p>
          <p className="text-sm">{t(domain.is_primary ? "Admin.Domain.status_active" : "Admin.Domain.notActiveYet")}</p>
          <p className="text-sm text-muted-foreground">{t("Admin.Domain.recordsHint")}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("Admin.Domain.records")}</caption>
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-3 font-medium">{t("Admin.Domain.type")}</th>
                  <th className="py-1 pr-3 font-medium">{t("Admin.Domain.name")}</th>
                  <th className="py-1 font-medium">{t("Admin.Domain.value")}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r, i) => (
                  <tr key={`${r.type}-${r.name}-${i}`} className="border-t">
                    <td className="py-1 pr-3">{r.type}</td>
                    <td className="py-1 pr-3 font-mono break-all">{r.name}</td>
                    <td className="py-1 font-mono break-all">
                      {r.value ?? t("Admin.Domain.valueUnknown")}
                      {r.value && <CopyValue value={r.value} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {records.some((r) => r.type === "CNAME" && r.name === domain.hostname) && (
            <p className="text-sm text-muted-foreground">{t("Admin.Domain.apexHint")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              onClick={() => run(async () => {
                const c = await checkDomain();
                setRecords(c.records);
                if (c.status) {
                  const tone = c.status === "active" ? "success" : PROBLEM.has(c.status) ? "danger" : "warning";
                  setNote({ tone, text: t(`Admin.Domain.status_${c.status}` as TranslationKey) });
                }
                if (c.domain) setState((prev) => (prev ? { ...prev, domain: c.domain } : prev));
              })}
            >
              {t("Admin.Domain.check")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => confirm({
                title: t("Admin.Domain.remove"),
                message: t("Admin.Domain.removeConfirm"),
                destructive: true,
                onConfirm: () => void run(async () => { await removeDomain(); reload(); }),
              })}
            >
              {t("Admin.Domain.remove")}
            </Button>
          </div>
        </>
      )}
      <ConfirmDialog {...dialogProps} />
    </section>
  );
}
