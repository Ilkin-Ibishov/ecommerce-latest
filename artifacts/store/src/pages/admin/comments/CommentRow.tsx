import { CheckCircle, EyeOff, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getTranslatedField } from "@/lib/utils";
import { formatDate } from "@/lib/format-date";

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
    <div className="bg-card border border-border rounded-xl p-4 flex gap-4">
      {onToggleSelect && (
        <div className="flex items-center">
          <input type="checkbox" checked={selected ?? false} onChange={() => onToggleSelect(c.id)}
            aria-label={`${author} — ${productTitle}`}
            className="w-4 h-4 rounded border-border accent-green-500 cursor-pointer" />
        </div>
      )}
      <div className="flex-1">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <span className="text-sm font-medium">{author}</span>
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{productTitle}</span>
          {c.rating !== null && (
            <>
              <span className="text-xs text-muted-foreground">·</span>
              <span className="text-xs text-muted-foreground" aria-label={t("Admin.Comments.rating").replace("{rating}", String(c.rating))}>{"★".repeat(c.rating)}</span>
            </>
          )}
          <span className="text-xs text-muted-foreground">·</span>
          <span className="text-xs text-muted-foreground">{formatDate(c.created_at)}</span>
        </div>
        <p className="text-sm text-muted-foreground">{c.content}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {tab !== "approved" && (
          <button type="button" onClick={() => onModerate(c.id, true)} title={t("Admin.Comments.approve")} aria-label={t("Admin.Comments.approve")}
            className="p-1.5 rounded hover:bg-green-500/20 text-muted-foreground hover:text-green-400 transition">
            <CheckCircle size={16} aria-hidden="true" />
          </button>
        )}
        {tab !== "hidden" && (
          <button type="button" onClick={() => onModerate(c.id, false)} title={t("Admin.Comments.hide")} aria-label={t("Admin.Comments.hide")}
            className="p-1.5 rounded hover:bg-yellow-500/20 text-muted-foreground hover:text-yellow-400 transition">
            <EyeOff size={16} aria-hidden="true" />
          </button>
        )}
        {canDelete && (
          <button type="button" onClick={() => onDelete(c.id)} title={t("Admin.Comments.delete")} aria-label={t("Admin.Comments.delete")}
            className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition">
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
