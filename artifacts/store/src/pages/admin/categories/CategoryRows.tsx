import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { categoryTitle, missingLanguages, type CategoryNode } from "./category-tree";

export interface RowHandlers {
  canReorder: boolean;
  canDelete: boolean;
  onMove: (node: CategoryNode, siblings: CategoryNode[], dir: -1 | 1) => void;
  onToggle: (node: CategoryNode) => void;
  onAddSub: (node: CategoryNode) => void;
  onEdit: (node: CategoryNode) => void;
  onDelete: (node: CategoryNode) => void;
}

const iconBtn = "p-1.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition disabled:opacity-30 disabled:pointer-events-none";

function Row({ node, siblings, index, isSub, h }: { node: CategoryNode; siblings: CategoryNode[]; index: number; isSub: boolean; h: RowHandlers }) {
  const { t, locale } = useI18n();
  const title = categoryTitle(node.category_translations, locale, t("Admin.Products.untitled"));
  const missing = missingLanguages(node.category_translations);
  const name = (key: string) => t(key).replace("{name}", title);
  return (
    <tr className={`border-b border-border/50 transition ${isSub ? "hover:bg-muted/10" : "bg-muted/5 hover:bg-muted/20"}`}>
      <td className={isSub ? "px-4 py-2 pl-10 text-sm" : "px-4 py-3 font-semibold"}>
        <div className="flex flex-wrap items-center gap-2">
          {isSub && <span className="text-muted-foreground/40" aria-hidden="true">└</span>}
          {!isSub && node.icon_url && <img src={node.icon_url} alt="" className="w-5 h-5 rounded object-cover" />}
          <span className={isSub ? "text-muted-foreground" : undefined}>{title}</span>
          {!isSub && node.subcategories.length > 0 && <span className="text-xs text-muted-foreground font-normal">({node.subcategories.length})</span>}
          {missing.length > 0 && (
            <span className="text-[11px] font-normal text-amber-600 bg-amber-500/10 rounded px-1.5 py-0.5">
              {t("Admin.Categories.missingTranslations").replace("{langs}", missing.join(", ").toUpperCase())}
            </span>
          )}
        </div>
      </td>
      <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{node.productCount}</td>
      <td className="px-4 py-2 text-muted-foreground font-mono text-xs">{node.slug}</td>
      <td className="px-4 py-2">
        <span className={`text-xs rounded px-2 py-0.5 ${node.is_active ? "bg-green-500/10 text-green-700" : "bg-muted text-muted-foreground"}`}>
          {node.is_active ? t("Admin.Categories.statusActive") : t("Admin.Categories.statusHidden")}
        </span>
      </td>
      <td className="px-4 py-2">
        <div className="flex items-center justify-end gap-1">
          <button type="button" disabled={!h.canReorder || index === 0} onClick={() => h.onMove(node, siblings, -1)}
            aria-label={name("Admin.Categories.moveUp")} title={h.canReorder ? undefined : t("Admin.Categories.orderWhileSearching")} className={iconBtn}>
            <ArrowUp size={13} aria-hidden="true" />
          </button>
          <button type="button" disabled={!h.canReorder || index === siblings.length - 1} onClick={() => h.onMove(node, siblings, 1)}
            aria-label={name("Admin.Categories.moveDown")} title={h.canReorder ? undefined : t("Admin.Categories.orderWhileSearching")} className={iconBtn}>
            <ArrowDown size={13} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => h.onToggle(node)} aria-label={name(node.is_active ? "Admin.Categories.toggleHidden" : "Admin.Categories.toggleActive")} className={iconBtn}>
            {node.is_active ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
          </button>
          {!isSub && (
            <button type="button" onClick={() => h.onAddSub(node)} title={t("Admin.Categories.addSubcategory")}
              aria-label={`${t("Admin.Categories.addSubcategory")} ${title}`} className={iconBtn}>
              <Plus size={13} aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => h.onEdit(node)} aria-label={`${t("Admin.Common.edit")} ${title}`} className={iconBtn}>
            <Pencil size={13} aria-hidden="true" />
          </button>
          {h.canDelete && (
            <button type="button" onClick={() => h.onDelete(node)} aria-label={`${t("Admin.Common.delete")} ${title}`}
              className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition">
              <Trash2 size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

/** A main category's row and its subcategories' rows (S12c: order arrows, Aktiv/Gizli, counts, missing names). */
export function CategoryRows({ node, siblings, index, h }: { node: CategoryNode; siblings: CategoryNode[]; index: number; h: RowHandlers }) {
  return (
    <>
      <Row node={node} siblings={siblings} index={index} isSub={false} h={h} />
      {node.subcategories.map((sub, i) => (
        <Row key={sub.id} node={sub} siblings={node.subcategories} index={i} isSub h={h} />
      ))}
    </>
  );
}
