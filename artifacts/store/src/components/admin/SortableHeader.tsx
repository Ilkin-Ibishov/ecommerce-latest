import { ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

interface SortableHeaderProps {
  label: string;
  sortKey: string;
  currentSort: string | null;
  currentDir: "asc" | "desc";
  onSort: (key: string, dir: "asc" | "desc") => void;
  className?: string;
}

export function SortableHeader({ label, sortKey, currentSort, currentDir, onSort, className }: SortableHeaderProps) {
  const { t } = useI18n();
  const isActive = currentSort === sortKey;
  const nextDir = isActive && currentDir === "asc" ? "desc" : "asc";
  const isRightAligned = Boolean(className?.split(/\s+/).includes("text-right"));

  return (
    <th
      scope="col"
      aria-sort={isActive ? (currentDir === "asc" ? "ascending" : "descending") : undefined}
      className={cn("sticky top-0 z-[1] bg-background p-0 text-xs font-semibold whitespace-nowrap text-ink", className)}
    >
      <button
        type="button"
        aria-description={t("Admin.Common.sortable")}
        onClick={() => onSort(sortKey, nextDir)}
        className={cn(
          "inline-flex h-11 w-full select-none items-center gap-1 px-3 font-semibold transition-colors duration-(--d-touch) motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          isRightAligned && "justify-end",
        )}
      >
        <span>{label}</span>
        {isActive ? (
          currentDir === "asc" ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )
        ) : (
          <ChevronsUpDown size={14} className="text-subtle" aria-hidden="true" />
        )}
      </button>
    </th>
  );
}
