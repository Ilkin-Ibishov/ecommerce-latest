import { Link } from "wouter";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

import { dButtonVariants } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";

interface Props {
  title: string;
  dirty: boolean;
  saving: boolean;
  isNew?: boolean;
  onSave: () => void;
  backHref: string;
  backLabel: string;
}

/**
 * The product form's save bar. Desktop (lg+): sticky at the top with the title, like the board.
 * Phone and tablet: sticky at the bottom so "Save" is always under the thumb. One button in the DOM
 * either way (CSS order moves it).
 */
export function SaveBar({ title, dirty, saving, isNew = false, onSave, backHref, backLabel }: Props) {
  const { t } = useI18n();
  const state = saving
    ? t("Admin.StockUi.common.saving")
    : dirty
      ? t("Admin.StockUi.common.unsaved")
      : isNew
        ? ""
        : t("Admin.StockUi.common.allSaved");
  return (
    <StickyActionBar
      className={cn(
        "z-20 order-last flex items-center gap-3",
        "lg:order-first lg:top-0 lg:bottom-auto lg:border-b lg:border-t-0 lg:py-4",
      )}
    >
      <div className="hidden min-w-0 flex-1 lg:block">
        <Link href={backHref} className="group inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
          <ArrowLeft size={14} aria-hidden="true" className="transition-transform duration-200 group-hover:-translate-x-0.5 motion-reduce:transition-none" />
          <span className="d-link">{backLabel}</span>
        </Link>
        <p className="truncate text-[22px] font-semibold tracking-[-0.02em] text-foreground">{title}</p>
      </div>
      <span
        aria-live="polite"
        className={cn(
          "min-w-0 flex-1 truncate text-[13px] transition-colors duration-200 lg:flex-none",
          dirty && !saving ? "text-warning" : "text-muted-foreground",
        )}
      >
        {state}
      </span>
      <Link href={backHref} className={cn(dButtonVariants({ variant: "outline" }), "hidden sm:inline-flex")}>
        {t("Admin.Common.cancel")}
      </Link>
      <button type="button" onClick={onSave} disabled={saving} className={cn(dButtonVariants(), "min-w-32")}>
        {saving && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
        {saving ? t("Admin.Common.saving") : t("Admin.ProductForm.saveProduct")}
      </button>
    </StickyActionBar>
  );
}
