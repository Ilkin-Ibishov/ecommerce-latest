import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  name: string;
  price: ReactNode;
  limits: string[];
  /** "Current" badge, shown beside the name. */
  badge?: ReactNode;
  current: boolean;
  action: ReactNode;
  index: number;
}

/** One plan to pick: the current plan has an ink outline, the others a 1 px line that darkens on hover. */
export function PlanCard({ name, price, limits, badge, current, action, index }: Props) {
  return (
    <div
      className={cn(
        "d-rise flex flex-col gap-4 rounded-2xl border bg-card p-5 transition-[border-color,transform] duration-200 ease-d motion-reduce:transition-none",
        current ? "border-foreground ring-1 ring-foreground" : "border-border hover:-translate-y-0.5 hover:border-foreground/40",
      )}
      style={{ "--i": index } as React.CSSProperties}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">{name}</h3>
        {badge}
      </div>
      <p className="text-sm text-muted-foreground">{price}</p>
      <ul className="space-y-2 text-sm text-foreground">
        {limits.map((line) => (
          <li key={line} className="flex items-start gap-2">
            <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />
            {line}
          </li>
        ))}
      </ul>
      <div className="mt-auto">{action}</div>
    </div>
  );
}
