import {
  ChevronRight, LifeBuoy, Lock, Package, Phone, Receipt, Settings2, Sparkles, Tag, Trash2, Truck, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { AREA_LABEL_KEYS, auditArea, type AuditArea } from "@/components/admin/audit-areas";
import { isAuditDeleteAction } from "@/components/admin/audit-details";
import { auditHighlight, auditSentence, auditWho, type AuditLine } from "@/components/admin/audit-sentence";
import type { AuditGroup } from "@/pages/admin/audit/audit-feed";

const AREA_ICON: Record<AuditArea, [LucideIcon, string]> = {
  money: [Wallet, "bg-emerald-50 text-emerald-700"],
  counter: [Receipt, "bg-amber-50 text-amber-800"],
  stock: [Package, "bg-teal-50 text-teal-700"],
  orders: [Truck, "bg-violet-50 text-violet-700"],
  team: [Users, "bg-sky-50 text-sky-700"],
  storefront: [Tag, "bg-blue-50 text-blue-700"],
  settings: [Settings2, "bg-muted text-muted-foreground"],
  other: [Settings2, "bg-muted text-muted-foreground"],
};
const RED = "bg-destructive/10 text-destructive-text";
const RED_ACTIONS = /^(delete_|bulk_delete_|void_|reverse_|cancel_|reject_|waive_|write_off_)|take_out|transfer_out|deposit_refund|record_expense|counter_debt_write_off|remove_|auth_denied|not_returned/;

/** The icon and its tint: the topic's, red for what removes or takes money out, amber for Satio support. */
export function auditIcon(line: AuditLine, myId: string | null): [LucideIcon, string] {
  if (auditWho(line, myId).kind === "support") return [LifeBuoy, "bg-warning/10 text-warning-text"];
  if (line.action === "auth_denied") return [Lock, RED];
  if (isAuditDeleteAction(line.action)) return [Trash2, RED];
  if (auditWho(line, myId).kind === "system") return [Sparkles, "bg-muted text-muted-foreground"];
  if (line.action === "log_order_call") return [Phone, AREA_ICON.orders[1]];
  const [Icon, tint] = AREA_ICON[auditArea(line.action)];
  return [Icon, RED_ACTIONS.test(line.action) ? RED : tint];
}

function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function AuditEntry({ group, myId, selected, onOpen }: {
  group: AuditGroup;
  myId: string | null;
  selected: boolean;
  onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const line = group.lines[0]!;
  const [Icon, tint] = auditIcon(line, myId);
  const hi = auditHighlight(t, line);
  const deleted = isAuditDeleteAction(line.action);
  const area = t(AREA_LABEL_KEYS[auditArea(line.action)]);
  const count = group.lines.length;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "flex w-full items-start gap-3 border-t border-border px-4 py-3.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:px-5",
        selected && "bg-muted/70 shadow-[inset_3px_0_0_hsl(var(--foreground))]",
      )}
    >
      <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", tint)} aria-hidden="true">
        <Icon size={18} strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] leading-snug text-ink">
          {auditSentence(t, locale, line, myId)}
          {deleted && (
            <span className="ml-1.5 inline-block rounded-full bg-secondary px-2 py-px align-[1px] text-[11.5px] text-muted-foreground">
              {t("Admin.AuditFeed.deleted")}
            </span>
          )}
        </span>
        {hi && (
          <span className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1 text-[13px] text-ink">
            {hi.before !== undefined && <><span className="text-muted-foreground line-through">{hi.before}</span><span className="text-muted-foreground" aria-hidden="true">→</span></>}
            <span className="font-semibold text-ink">{hi.after}</span>
            {hi.more > 0 && <span className="text-muted-foreground">{t("Admin.AuditFeed.moreChanges").replace("{count}", String(hi.more))}</span>}
          </span>
        )}
        <span className="mt-1.5 block text-[12.5px] text-muted-foreground tabular">
          {hhmm(line.created_at)} · {area}
          {count > 1 && <> · <span className="font-medium text-ink">{t("Admin.AuditFeed.times").replace("{count}", String(count))}</span></>}
          {line.action === "auth_denied" && <> · {t("Admin.AuditFeed.nothingChanged")}</>}
        </span>
      </span>
      <ChevronRight size={18} className="mt-2 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

