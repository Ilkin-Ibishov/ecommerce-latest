import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import {
  isOptionValueInStock,
  type StorefrontOptionType,
  type StorefrontVariant,
} from "@/lib/storefront/variants";

interface Props {
  optionTypes: StorefrontOptionType[];
  variants: StorefrontVariant[];
  selected: Record<string, string>;
  onSelect: (optionTypeId: string, optionValueId: string) => void;
  availabilityPending?: boolean;
}

/** Accessible radio-chip option picker with roving tabindex & arrow-key nav (#754 Phase 3). */
export function VariantSelector({
  optionTypes,
  variants,
  selected,
  onSelect,
  availabilityPending = false,
}: Props) {
  const { t } = useI18n();
  if (optionTypes.length === 0) return null;

  return (
    <div className="flex flex-col gap-3.5">
      {optionTypes.map((ot) => {
        const currentValue = ot.values.find((v) => v.id === selected[ot.id])?.value;
        const activeIdx = Math.max(0, ot.values.findIndex((v) => v.id === selected[ot.id]));
        const moveFocus = (group: HTMLElement | null, nextIdx: number) => {
          const val = ot.values[nextIdx];
          if (!val) return;
          onSelect(ot.id, val.id);
          const radios = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
          radios?.[nextIdx]?.focus();
        };

        return (
          <div key={ot.id} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-foreground">{ot.name || t("ProductDetail.variantPick")}</span>
              {currentValue && <span className="text-muted-foreground">{currentValue}</span>}
            </div>
            <div role="radiogroup" aria-label={ot.name || t("ProductDetail.variantPick")} className="flex flex-wrap gap-2">
              {ot.values.map((val, idx) => {
                const isSelected = selected[ot.id] === val.id;
                const inStock = availabilityPending || isOptionValueInStock(variants, optionTypes, selected, ot.id, val.id);
                return (
                  <button
                    key={val.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={idx === activeIdx ? 0 : -1}
                    onClick={() => onSelect(ot.id, val.id)}
                    onKeyDown={(e) => {
                      const len = ot.values.length;
                      if (len <= 1) return;
                      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                        e.preventDefault();
                        moveFocus(e.currentTarget.parentElement, (idx + 1) % len);
                      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                        e.preventDefault();
                        moveFocus(e.currentTarget.parentElement, (idx - 1 + len) % len);
                      }
                    }}
                    className={cn(
                      "min-h-10 rounded-[10px] border px-3.5 py-2 text-sm font-medium transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "border-foreground bg-foreground text-background"
                        : inStock
                          ? "border-border bg-background text-foreground hover:border-foreground/50"
                          : "border-dashed border-border bg-muted/50 text-muted-foreground line-through",
                    )}
                  >
                    {val.value}
                    {!inStock && <span className="sr-only"> — {t("ProductDetail.outOfStock")}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
