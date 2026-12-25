import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface RadioCardProps {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  /** Position in the list, for the staggered entrance. */
  index?: number;
  invalid?: boolean;
  title: ReactNode;
  aside?: ReactNode;
  description?: ReactNode;
}

/** One choice of the delivery section as a card with its radio button: a delivery method, pickup or delivery, a time. */
export function RadioCard({ name, value, checked, onChange, index = 0, invalid, title, aside, description }: RadioCardProps) {
  return (
    <label
      style={{ "--i": index } as CSSProperties}
      className={cn(
        "d-rise flex cursor-pointer items-center gap-3.5 rounded-xl border bg-background p-4 transition-[border-color,box-shadow,background-color] duration-[120ms] ease-d",
        "hover:border-ink/40 has-[:checked]:border-ink has-[:checked]:shadow-[inset_0_0_0_1px_hsl(var(--foreground))]",
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
        invalid ? "border-destructive" : "border-input",
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        aria-invalid={invalid || undefined}
        className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-subtle bg-background transition-[border-width,border-color] duration-[120ms] ease-d checked:border-[6px] checked:border-primary focus:outline-none"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[15px] font-medium text-ink">{title}</span>
          {aside}
        </span>
        {description && <span className="mt-0.5 block text-[13px] text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}
