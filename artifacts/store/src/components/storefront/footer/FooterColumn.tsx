import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A footer column. On phones it folds into a 48 px row that opens on tap (aria-expanded),
 * so the footer stays short; from md up the title is plain text and the links always show.
 */
export function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="border-b border-border md:border-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-12 w-full items-center justify-between text-left text-[15px] font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:hidden"
      >
        {title}
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={cn("text-muted-foreground transition-transform duration-200 ease-d", open && "rotate-180")}
        />
      </button>
      <p className="mb-3 hidden text-sm font-semibold text-foreground md:block">{title}</p>
      <div id={panelId} className={cn("pb-4 md:block md:pb-0", open ? "d-fade block" : "hidden")}>
        {children}
      </div>
    </div>
  );
}
