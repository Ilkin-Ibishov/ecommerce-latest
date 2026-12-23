import { Link } from "wouter";
import type { Column } from "@/components/admin/DataTable";
import { Badge } from "@/components/ui/badge";
import type { MessageKey } from "@/lib/i18n/messages";
import { formatDateTime } from "@/lib/format-date";
import { ACTION_LABEL_KEYS, ENTITY_LABEL_KEYS, getAuditEntityHref } from "@/components/admin/audit-action-labels";
import { fallbackAuditLabel, isAuditDeleteAction, readAuditDetails } from "@/components/admin/audit-details";
import { auditFieldLabel, auditTone, auditValue } from "@/components/admin/audit-format";

export interface AuditLogRow {
  id: string;
  created_at: string;
  action: string;
  actor_id?: string | null;
  entity: string | null;
  entity_id: string | null;
  changes?: Record<string, unknown> | null;
  users: { full_name: string | null } | null;
  /** #656: the name saved when the line was written; shown when the person was removed. */
  actor_name?: string | null;
}

type T = (key: MessageKey) => string;

/**
 * #655 columns: Nə vaxt · Kim · Nə etdi · Nəyə · Ətraflı. Plain words, no internal codes or ids on hover. On a phone
 * the details cell has no label and takes the card's full width, so an open panel stays inside its card.
 */
export function auditColumns(t: T, myId: string | null): Column<AuditLogRow>[] {
  const actionLabel = (a: string) => (ACTION_LABEL_KEYS[a] ? t(ACTION_LABEL_KEYS[a]!) : a);
  return [
    {
      key: "time",
      header: t("Admin.Audit.columnTime"),
      className: "h-auto tabular text-muted-foreground text-xs whitespace-nowrap",
      cell: (log) => formatDateTime(log.created_at),
    },
    {
      key: "admin",
      header: t("Admin.Audit.columnAdmin"),
      className: "h-auto text-sm text-ink",
      cell: (log) => (
        <span className="font-medium">
          {log.users?.full_name || log.actor_name || t("Admin.Audit.unknownAdmin")}
          {myId && log.actor_id === myId && <span className="ml-1 text-xs font-normal text-muted-foreground">{t("Admin.Audit.you")}</span>}
        </span>
      ),
    },
    {
      key: "action",
      header: t("Admin.Audit.columnAction"),
      className: "h-auto text-xs",
      cell: (log) => <Badge variant={auditTone(log.action)}>{actionLabel(log.action)}</Badge>,
    },
    {
      key: "entity",
      header: t("Admin.Audit.columnEntity"),
      className: "h-auto text-xs text-muted-foreground",
      cell: (log) => {
        const deleted = isAuditDeleteAction(log.action);
        const href = deleted ? null : getAuditEntityHref(log.entity, log.entity_id);
        const labelKey = log.entity ? ENTITY_LABEL_KEYS[log.entity] : undefined;
        const name = readAuditDetails(log.changes).label ?? fallbackAuditLabel(log.entity, log.entity_id);
        const content = (
          <span className="inline-flex flex-wrap items-baseline gap-x-1">
            <span>{labelKey ? t(labelKey) : log.entity}</span>
            {name && <span className="break-words font-medium text-ink">· {name}</span>}
            {deleted && <span className="text-muted-foreground">({t("Admin.Audit.deletedTag")})</span>}
          </span>
        );
        return href ? <Link href={href} className="d-link text-ink">{content}</Link> : content;
      },
    },
    {
      key: "changes",
      header: t("Admin.Audit.columnDetails"),
      label: "",
      className: "h-auto text-xs md:max-w-sm",
      cell: (log) => {
        const { rows } = readAuditDetails(log.changes);
        if (rows.length === 0) return <span className="text-muted-foreground">—</span>;
        const lines = rows.map((r) => ({
          key: r.key,
          name: auditFieldLabel(t, r.key),
          text: r.isChange
            ? `${auditValue(t, r.key, r.before)} → ${auditValue(t, r.key, r.after)}`
            : auditValue(t, r.key, r.value),
        }));
        // Two lines or fewer read in place; more open on demand.
        const list = (
          <dl className="space-y-1">
            {lines.map((l) => (
              <div key={l.key} className="flex flex-wrap gap-x-2">
                <dt className="shrink-0 text-muted-foreground">{l.name}:</dt>
                <dd className="min-w-0 break-words text-ink">{l.text}</dd>
              </div>
            ))}
          </dl>
        );
        if (lines.length <= 2) return list;
        return (
          <details className="w-full text-xs">
            <summary className="inline-flex min-h-9 cursor-pointer select-none items-center font-medium text-ink underline-offset-2 hover:underline">
              {t("Admin.Audit.viewChanges")}
            </summary>
            <div className="d-fade mt-2 w-full rounded-[10px] bg-muted p-3">{list}</div>
          </details>
        );
      },
    },
  ];
}
