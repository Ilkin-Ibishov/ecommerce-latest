import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

const ARROW =
  "d-press inline-flex h-11 w-11 items-center justify-center rounded-full border border-input bg-background text-foreground hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Previous / next buttons (44 px) and pill dots for the home hero's banners. */
export function HeroControls({
  count,
  current,
  onPrev,
  onNext,
  onPick,
}: {
  count: number;
  current: number;
  onPrev: () => void;
  onNext: () => void;
  onPick: (index: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-1 flex items-center gap-3 border-t border-border/60 pt-4">
      <button type="button" onClick={onPrev} className={ARROW} aria-label={t("Aria.previous")}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <button type="button" onClick={onNext} className={ARROW} aria-label={t("Aria.next")}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      <div className="ml-1 flex items-center">
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(i)}
            aria-label={`Slide ${i + 1}`}
            aria-current={i === current ? "true" : undefined}
            className="group grid h-8 min-w-6 place-items-center px-1 focus-visible:outline-none"
          >
            <span
              className={cn(
                "block h-1.5 rounded-full transition-[width,background-color] duration-300 ease-d group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2",
                i === current ? "w-6 bg-foreground" : "w-1.5 bg-foreground/20 group-hover:bg-foreground/40",
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
