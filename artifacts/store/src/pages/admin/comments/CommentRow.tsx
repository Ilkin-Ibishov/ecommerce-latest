import { CheckCircle, EyeOff, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { formatDate } from "@/lib/format-date";

import { dButtonVariants } from "@/components/ui/button";
export type CommentTab = "pending" | "approved" | "hidden";

export interface AdminCommentRow {
  id: string;
  content: string;
  rating: number | null;
  approved: boolean;
  moderated_at: string | null;
  created_at: string;
  users?: { full_name?: string | null } | null;
  products?: { slug?: string; product_translations?: { lang_code: string; title: string }[] } | null;
}

interface Props {
  comment: AdminCommentRow;
  tab: CommentTab;
  canDelete: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onModerate: (id: string, approved: boolean) => void;
  onDelete: (id: string) => void;
}

/** One review on the moderation page (S12c): approve from waiting or hidden, hide from waiting or approved. */
export function CommentRow({ comment: c, tab, canDelete, selected, onToggleSelect, onModerate, onDelete }: Props) {
  const { t, locale } = useI18n();
  const author = c.users?.full_name || t("Admin.Comments.anonymous");
  const productTitle = getTranslatedField(c.products?.product_translations ?? [], locale, "title", c.products?.slug ?? t("Admin.Comments.unknownProduct"));
  return (
    <article className="d-rise flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:gap-4 md:p-5">
      {onToggleSelect && (
        <div className="flex items-start">
          <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center md:min-h-0 md:min-w-0 md:pt-0.5">
            <input type="checkbox" checked={selected ?? false} onChange={() => onToggleSelect(c.id)}
              aria-label={`${author} — ${productTitle}`}
              className="size-5 cursor-pointer rounded border-input accent-foreground" />
          </label>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-sm font-semibold text-ink">{author}</span>
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{productTitle}</span>
          {c.rating !== null && (
            <>
              <span className="text-xs text-muted-foreground">·</span>
              <span className="text-xs tracking-[0.08em] text-ink" aria-label={t("Admin.Comments.rating").replace("{rating}", String(c.rating))}>{"★".repeat(c.rating)}</span>
            </>
          )}
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{formatDate(c.created_at)}</span>
        </div>
        <p className="text-[15px] leading-relaxed text-text-2">{c.content}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-start gap-2">
        {tab !== "approved" && (
          <button type="button" onClick={() => onModerate(c.id, true)} title={t("Admin.Comments.approve")} aria-label={t("Admin.Comments.approve")}
            className={dButtonVariants({ className: "px-3.5" })}>
            <CheckCircle size={16} aria-hidden="true" />
            <span aria-hidden="true">{t("Admin.Comments.approve")}</span>
          </button>
        )}
        {tab !== "hidden" && (
          <button type="button" onClick={() => onModerate(c.id, false)} title={t("Admin.Comments.hide")} aria-label={t("Admin.Comments.hide")}
            className="d-press inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-input bg-background px-3.5 text-sm font-medium text-ink hover:bg-muted md:min-h-9">
            <EyeOff size={16} aria-hidden="true" />
            <span aria-hidden="true">{t("Admin.Comments.hide")}</span>
          </button>
        )}
        {canDelete && (
          <button type="button" onClick={() => onDelete(c.id)} title={t("Admin.Comments.delete")} aria-label={t("Admin.Comments.delete")}
            className="d-press inline-flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive md:size-9">
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
}
