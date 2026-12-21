import { useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

import { fill } from "@/lib/i18n/fill";
/** Design D star picker (MShopReview board): five 48px tiles, the picked stars turn amber. */
export function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(0);
  return (
    <div className="flex gap-1.5" onMouseLeave={() => setHovered(0)}>
      {[1, 2, 3, 4, 5].map((s) => {
        const on = s <= (hovered || value);
        return (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            onMouseEnter={() => setHovered(s)}
            aria-label={fill(t("StoreBrowse.reviews.star"), { n: s })}
            aria-pressed={s === value}
            className={cn(
              "d-press flex size-12 items-center justify-center rounded-xl border border-input bg-background transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on && "border-warning/50",
            )}
          >
            <Star
              size={24}
              aria-hidden
              className={cn("transition-[color,transform] duration-[120ms]", on ? "scale-105 fill-current text-warning" : "text-subtle")}
            />
          </button>
        );
      })}
    </div>
  );
}
