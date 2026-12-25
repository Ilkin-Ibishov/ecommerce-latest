/**
 * The connected domain (#415, canvas AdminDomain): status pill, the three DNS records, what the last check
 * said, Check, and disconnect with an inline confirm. "Check" runs one check when pressed; nothing runs by itself.
 */
import { useState } from "react";
import type { OwnDomainCheckStatus, OwnDomainDnsRecord, OwnDomain } from "@workspace/api-client-react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/fill";
import { formatDate } from "@/lib/format-date";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { DnsRecordCard } from "@/components/admin/domain/DnsRecordCard";
import { domainPill, isProblem } from "@/lib/own-domain-view";

interface Props {
  domain: OwnDomain;
  status: OwnDomainCheckStatus | null;
  records: OwnDomainDnsRecord[];
  until: string | null;
  busy: boolean;
  lastCheck: Date | null;
  onCheck: () => void;
  onRemove: () => void;
}

export function OwnDomainPanel({ domain, status, records, until, busy, lastCheck, onCheck, onRemove }: Props) {
  const { t } = useI18n();
  const [removing, setRemoving] = useState(false);
  const root = domain.hostname;
  const active = domain.is_primary;
  // www fallback (#415): www is primary because the apex record could not be confirmed; Check can still move it to the apex.
  const onWww = active && domain.primary_host === domain.www;
  const live = domain.primary_host ?? root;
  const pill = domainPill(onWww ? "active_www" : active ? "active" : status);
  const showApexHint = records.some((r) => r.type === "CNAME" && r.name === root);

  return (
    <Panel
      title={root}
      description={t("Admin.Domain.recordsHint")}
      action={<Badge variant={pill.tone} dot={pill.tone === "warning"}>{t(`Admin.Domain.${pill.key}` as TranslationKey)}</Badge>}
    >
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3" aria-label={t("Admin.Domain.records")}>
          {records.map((r, i) => <DnsRecordCard key={`${r.type}-${r.name}-${i}`} record={r} root={root} />)}
        </ul>
        <p className="text-xs text-muted-foreground">{t("Admin.Domain.nameHint")}</p>
        {showApexHint && (!active || onWww) && <p className="text-xs text-muted-foreground">{t("Admin.Domain.apexHint")}</p>}

        {!active && status && status !== "active" && (
          <Notice tone={isProblem(status) ? "danger" : "warning"}>{t(`Admin.Domain.status_${status}` as TranslationKey)}</Notice>
        )}
        {active && (
          <Notice tone="success" title={fill(t("Admin.Domain.activeTitle"), { root: live })}>
            {fill(t("Admin.Domain.activeText"), { root: live })}
          </Notice>
        )}
        {onWww && (
          <Notice tone="warning" title={fill(t("Admin.Domain.wwwTitle"), { root, www: domain.www })}>
            {fill(t("Admin.Domain.wwwText"), { root, www: domain.www })}
          </Notice>
        )}
        {until && (
          <Notice
            tone="warning"
            title={fill(t("Admin.Domain.endingTitle"), { root: live, date: formatDate(until) })}
            action={<Link href="/admin/plan" className="text-sm font-semibold underline">{t("Admin.Domain.stayPro")}</Link>}
          >
            {t("Admin.Domain.endingText")}
          </Notice>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {(!active || onWww) && (
            <Button className="min-h-11" disabled={busy} onClick={onCheck}>{t("Admin.Domain.check")}</Button>
          )}
          {active && (
            <a href={`https://${live}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-[10px] border border-border px-4 text-sm font-semibold">
              {t("Admin.Domain.openStore")}
            </a>
          )}
          <Button variant="outline" className="min-h-11 text-destructive-text" disabled={busy} onClick={() => setRemoving(true)}>
            {t("Admin.Domain.remove")}
          </Button>
          {(!active || onWww) && (
            <span className="text-xs text-muted-foreground">
              {lastCheck ? fill(t("Admin.Domain.lastCheck"), { time: lastCheck.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }) : t("Admin.Domain.notChecked")}
            </span>
          )}
        </div>

        {removing && (
          <div role="alertdialog" aria-label={t("Admin.Domain.remove")} className="flex flex-col gap-3 rounded-[12px] border border-destructive/30 p-3 text-sm">
            <span>{fill(t("Admin.Domain.removeConfirm"), { root })}</span>
            <div className="flex gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => setRemoving(false)}>{t("Admin.Domain.removeKeep")}</Button>
              <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => { setRemoving(false); onRemove(); }}>
                {t("Admin.Domain.removeYes")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
