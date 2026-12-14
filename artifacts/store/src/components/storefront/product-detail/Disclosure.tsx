import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Design D accordion row: a full-width heading button and a body whose height animates open and shut
 * (grid rows 0fr → 1fr), so long descriptions do not jump.
 */
export function Disclosure({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="border-b border-border">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="group flex min-h-14 w-full items-center justify-between gap-4 py-4 text-left text-lg font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {title}
          <ChevronDown
            size={20}
            aria-hidden
            className={cn("shrink-0 text-muted-foreground transition-transform duration-[260ms] ease-(--ease-d) group-hover:text-foreground", open && "rotate-180")}
          />
        </button>
      </h2>
      <div
        id={id}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-[260ms] ease-(--ease-d) motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pb-6">{children}</div>
        </div>
      </div>
    </section>
  );
}
