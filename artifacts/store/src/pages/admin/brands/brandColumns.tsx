import { Pencil, Trash2, ImageIcon, ArrowUp, ArrowDown } from "lucide-react";
import type { Column } from "@/components/admin/DataTable";
import type { BrandEntry } from "./types";

export function buildBrandColumns({
  t, reorderIds, moveItem, toggleActive, handleEdit, handleDelete, canManage,
}: {
  t: (key: string) => string;
  reorderIds: string[] | null;
  moveItem: (id: string, direction: "up" | "down") => void;
  toggleActive: (brand: BrandEntry) => void;
  handleEdit: (brand: BrandEntry) => void;
  handleDelete: (brand: BrandEntry) => void;
  /** #541: every brand change (PATCH, DELETE, reorder) needs products.manage. */
  canManage: boolean;
}): Column<BrandEntry>[] {
  const columns: Column<BrandEntry>[] = [
    {
      key: "logo",
      header: t("Admin.Brands.logo"),
      cell: (row) => (
        <div className="w-10 h-10 rounded bg-muted border border-border overflow-hidden flex items-center justify-center">
          {row.logo_url ? (
            <img
              src={row.logo_url}
              alt={row.name}
              className="w-full h-full object-contain p-1"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />
          ) : (
            <ImageIcon size={16} className="text-muted-foreground/40" />
          )}
        </div>
      ),
      className: "w-16",
    },
    {
      key: "name",
      header: t("Admin.Brands.name"),
      cell: (row) => <span className="font-medium">{row.name}</span>,
    },
    {
      key: "status",
      header: t("Admin.Brands.status"),
      cell: (row) => (
        <button
          onClick={() => toggleActive(row)}
          disabled={!canManage}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
            row.is_active ? "bg-primary" : "bg-muted"
          }`}
          role="switch"
          aria-checked={row.is_active}
          aria-label={`${row.name} ${t("Admin.Brands.status")}`}
        >
          <span
            className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
              row.is_active ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      ),
      className: "w-24",
    },
    {
      key: "actions",
      header: t("Admin.Brands.actions"),
      cell: (row) => {
        const idx = reorderIds ? reorderIds.indexOf(row.id) : -1;
        const isFirst = idx === 0;
        const isLast = idx === (reorderIds ? reorderIds.length - 1 : 0);
        return (
          <div className="flex items-center gap-1">
            <button
              onClick={() => moveItem(row.id, "up")}
              disabled={isFirst}
              className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label={`${t("Admin.Brands.moveUp")} ${row.name}`}
            >
              <ArrowUp size={15} />
            </button>
            <button
              onClick={() => moveItem(row.id, "down")}
              disabled={isLast}
              className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label={`${t("Admin.Brands.moveDown")} ${row.name}`}
            >
              <ArrowDown size={15} />
            </button>
            <button
              onClick={() => handleEdit(row)}
              className="p-2 rounded-lg text-muted-foreground hover:bg-muted transition"
              aria-label={`${t("Admin.Brands.edit")} ${row.name}`}
            >
              <Pencil size={15} />
            </button>
            <button
              onClick={() => handleDelete(row)}
              className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition"
              aria-label={`${t("Admin.Brands.delete")} ${row.name}`}
            >
              <Trash2 size={15} />
            </button>
          </div>
        );
      },
      className: "w-36",
    },
  ];
  return canManage ? columns : columns.filter((c) => c.key !== "actions");
}
