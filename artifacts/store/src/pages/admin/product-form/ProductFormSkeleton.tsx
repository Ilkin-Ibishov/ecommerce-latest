import { useI18n } from "@/lib/i18n/context";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { Skeleton } from "@/components/ui/skeleton";

/** Loading look of the product form: the two columns as grey blocks, shown only after 300 ms. */
export function ProductFormSkeleton() {
  const { t } = useI18n();
  const show = useDelayedFlag(true);
  if (!show) return <span className="sr-only">{t("Admin.Common.loading")}</span>;
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only">{t("Admin.Common.loading")}</span>
      <Skeleton className="h-9 w-64 rounded-lg" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)] lg:gap-8">
        <div className="space-y-6">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
