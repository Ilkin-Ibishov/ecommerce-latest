import type { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { formatDateTime } from "@/lib/format-date";
import { dButtonVariants } from "@/components/ui/button";
import { ACTION_LABEL_KEYS, getAuditEntityHref } from "@/components/admin/audit-action-labels";
import { AREA_LABEL_KEYS, auditArea } from "@/components/admin/audit-areas";
import { isAuditDeleteAction } from "@/components/admin/audit-details";
import { auditHighlight, auditRowTexts, auditSentence, auditWho, type AuditLine } from "@/components/admin/audit-sentence";
import { auditIcon } from "@/pages/admin/audit/AuditEntry";
import type { AuditGroup } from "@/pages/admin/audit/audit-feed";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-border py-2.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right text-ink">{children}</dd>
    </div>
  );
}

/** The detail of one feed entry: who, when, the topic, every change in plain words, and the lines of a group. */
export function AuditDetail({ group, myId }: { group: AuditGroup; myId: string | null }) {
  const { t, locale } = useI18n();
  const line = group.lines[0]!;
  const [Icon, tint] = auditIcon(line, myId);
  const who = auditWho(line, myId);
  const whoText =
    who.kind === "self" ? `${t("Admin.AuditFeed.you")} · ${t("Admin.AuditFeed.ownerRole")}`
    : who.kind === "support" ? t("Admin.AuditFeed.support")
    : who.kind === "system" ? t("Admin.AuditFeed.satio")
    : who.name || t("Admin.AuditFeed.unknown");
  const rows = auditRowTexts(t, line);
  const href = isAuditDeleteAction(line.action) ? null : getAuditEntityHref(line.entity, line.entity_id);
  const actionKey = ACTION_LABEL_KEYS[line.action];
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", tint)} aria-hidden="true">
          <Icon size={19} strokeWidth={1.8} />
        </span>
        <p className="min-w-0 break-words text-[17px] font-medium leading-snug text-ink">{auditSentence(t, locale, line, myId)}</p>
      </div>
      <dl>
        <Fact label={t("Admin.AuditFeed.detailWho")}>{whoText}</Fact>
        <Fact label={t("Admin.AuditFeed.detailWhen")}><span className="tabular">{formatDateTime(line.created_at)}</span></Fact>
        <Fact label={t("Admin.AuditFeed.detailArea")}>{t(AREA_LABEL_KEYS[auditArea(line.action)])}</Fact>
        {actionKey && <Fact label={t("Admin.AuditFeed.detailWhat")}>{t(actionKey)}</Fact>}
      </dl>
      {rows.length > 0 && (
        <section>
          <h3 className="text-[15px] font-semibold text-ink">{t("Admin.AuditFeed.detailChanged")}</h3>
          <dl className="mt-1">
            {rows.map((r) => (
              <Fact key={r.key} label={r.name}>
                {r.before !== undefined ? (
                  <><span className="text-muted-foreground line-through">{r.before}</span> <span className="text-muted-foreground" aria-hidden="true">→</span> <b className="font-semibold">{r.after}</b></>
                ) : <span className="whitespace-pre-line">{r.value}</span>}
              </Fact>
            ))}
          </dl>
        </section>
      )}
      {group.lines.length > 1 && (
        <section>
          <h3 className="text-[15px] font-semibold text-ink">{t("Admin.AuditFeed.detailItems").replace("{count}", String(group.lines.length))}</h3>
          <ul className="mt-1">
            {group.lines.map((l) => {
              const hi = auditHighlight(t, l);
              return (
                <li key={l.id} className="border-b border-border py-2.5 text-sm">
                  <span className="block break-words text-ink">{auditSentence(t, locale, l, myId)}</span>
                  <span className="text-[12.5px] text-muted-foreground tabular">
                    {formatDateTime(l.created_at)}
                    {hi && <> · {hi.before !== undefined ? `${hi.before} → ` : ""}{hi.after}</>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {href && (
        <Link href={href} className={cn(dButtonVariants({ variant: "default" }), "w-full")}>{t("Admin.AuditFeed.open")}</Link>
      )}
    </div>
  );
}
