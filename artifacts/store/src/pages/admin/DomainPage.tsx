/**
 * Settings › Own domain, Pro only (#415, canvas AdminDomain, docs/rules/01-stores-and-accounts.md): the owner
 * types a domain, adds the three DNS records shown, presses Check, and can disconnect it. Non-Pro shops see why.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import type { OwnDomainCheckStatus, OwnDomainDnsRecord, OwnDomainState } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/fill";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { OwnDomainPanel } from "@/components/admin/domain/OwnDomainPanel";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { addDomain, checkDomain, loadDomain, refusal, removeDomain } from "@/lib/admin-plan";
import { cleanDomainInput, looksLikeDomain } from "@/lib/own-domain-view";

function HowItWorks() {
  const { t } = useI18n();
  return (
    <Panel tone="muted" title={t("Admin.Domain.howTitle")}>
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-muted-foreground">
        {(["how1", "how2", "how5", "how3", "how4"] as const).map((k) => <li key={k}>{t(`Admin.Domain.${k}`)}</li>)}
      </ol>
    </Panel>
  );
}

export default function DomainPage() {
  const { t } = useI18n();
  const [state, setState] = useState<OwnDomainState | null>(null);
  const [records, setRecords] = useState<OwnDomainDnsRecord[]>([]);
  const [status, setStatus] = useState<OwnDomainCheckStatus | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [lastCheck, setLastCheck] = useState<Date | null>(null);

  const reload = useCallback(() => {
    setLoadError(false);
    loadDomain().then((d) => { setState(d); setRecords(d.records); setStatus(d.status ?? null); }, () => setLoadError(true));
  }, []);
  useEffect(reload, [reload]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      const { code, body } = refusal(err);
      // A refused hostname says why (platform domain, reserved name); the plain "not valid" line covers the rest.
      const reason = code === "invalid_hostname" && typeof body.reason === "string" ? `Admin.Domain.error_${code}_${body.reason}` : "";
      const pick = [reason, code ? `Admin.Domain.error_${code}` : ""].find((k) => k && t(k as TranslationKey) !== k);
      setError(pick ? t(pick as TranslationKey) : t("Admin.Plan.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  const root = cleanDomainInput(input);
  const valid = looksLikeDomain(root);
  const domain = state?.domain ?? null;
  const canAdd = state?.can_add ?? state?.allowed ?? false;

  return (
    <div className="flex flex-col gap-5">
      <AdminPageHeader title={t("Admin.Domain.title")} subtitle={t("Admin.Domain.subtitle")} back={{ href: "/admin/settings", label: t("Admin.Domain.back") }} />
      {loadError && (
        <Notice tone="danger" title={t("Admin.Domain.loadFailed")} action={<Button size="sm" variant="outline" onClick={reload}>{t("Admin.Plan.retry")}</Button>} />
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {state && (
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1 lg:max-w-[820px]">
            {domain ? (
              <OwnDomainPanel
                domain={domain}
                status={status}
                records={records}
                until={state.until ?? null}
                busy={busy}
                lastCheck={lastCheck}
                onCheck={() => void run(async () => {
                  const c = await checkDomain();
                  setRecords(c.records);
                  setStatus(c.status ?? null);
                  setLastCheck(new Date());
                  if (c.domain) setState((prev) => (prev ? { ...prev, domain: c.domain } : prev));
                })}
                onRemove={() => void run(async () => { await removeDomain(); setStatus(null); setLastCheck(null); reload(); })}
              />
            ) : !canAdd ? (
              <Panel title={t("Admin.Domain.lockTitle")} description={t("Admin.Domain.lockText")}>
                <Link href="/admin/plan" className="inline-flex min-h-12 w-full items-center justify-center rounded-[10px] bg-foreground px-4 text-[15px] font-semibold text-background sm:w-auto">
                  {t("Admin.Domain.goPro")}
                </Link>
              </Panel>
            ) : (
              <Panel title={t("Admin.Domain.enterTitle")} description={t("Admin.Domain.enterText")}>
                <form
                  className="flex flex-col gap-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (valid) void run(async () => { await addDomain(root); setInput(""); reload(); });
                  }}
                >
                  <Field label={t("Admin.Domain.hostname")} error={input.trim() && !valid ? t("Admin.Domain.error_invalid_hostname") : undefined}>
                    <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("Admin.Domain.hostnamePlaceholder")} autoComplete="off" spellCheck={false} inputMode="url" />
                  </Field>
                  {valid && <p className="rounded-[10px] bg-muted px-3 py-2 text-sm">{fill(t("Admin.Domain.preview"), { root })}</p>}
                  <Button type="submit" className="min-h-12" disabled={busy || !valid}>{t("Admin.Domain.add")}</Button>
                </form>
              </Panel>
            )}
          </div>
          <div className="lg:w-[340px] lg:shrink-0"><HowItWorks /></div>
        </div>
      )}
    </div>
  );
}
