/** One DNS record the owner adds (#415): type, name and value, each copyable, with what the last check saw. */
import { useState } from "react";
import type { OwnDomainDnsRecord } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/fill";
import { Button } from "@/components/ui/button";
import { recordPurpose, recordStateKey } from "@/lib/own-domain-view";

const STATE_CLASS: Record<string, string> = {
  found: "text-success",
  missing: "text-warning-text",
  error: "text-destructive-text",
};

function CopyField({ label, value }: { label: string; value: string | null }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  const copy = () => {
    if (!value) return;
    navigator.clipboard?.writeText(value).then(() => {
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }, () => {});
  };
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-[10px] bg-muted px-3 py-2">
      <div className="flex min-w-0 flex-col">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="font-mono text-[13px] break-all">{value ?? t("Admin.Domain.valueUnknown")}</span>
      </div>
      {value && (
        <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={copy}>
          {t(done ? "Admin.Domain.copied" : "Admin.Domain.copy")}
        </Button>
      )}
    </div>
  );
}

export function DnsRecordCard({ record, root }: { record: OwnDomainDnsRecord; root: string }) {
  const { t } = useI18n();
  const why = fill(t(`Admin.Domain.why_${recordPurpose(record, root)}` as TranslationKey), { root });
  return (
    <li className="flex flex-col gap-2 rounded-[12px] border border-border p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-baseline gap-2">
          <strong className="text-sm">{record.type}</strong>
          <span className="text-xs text-muted-foreground">{why}</span>
        </span>
        <span className={`shrink-0 text-xs font-semibold ${STATE_CLASS[record.state ?? ""] ?? "text-muted-foreground"}`}>
          {t(`Admin.Domain.${recordStateKey(record)}` as TranslationKey)}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <CopyField label={t("Admin.Domain.name")} value={record.name} />
        <CopyField label={t("Admin.Domain.value")} value={record.value} />
      </div>
    </li>
  );
}
