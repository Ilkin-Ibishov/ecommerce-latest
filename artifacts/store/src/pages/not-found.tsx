import { Link } from "wouter";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { useI18n } from "@/lib/i18n/context";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchField } from "@/components/storefront/browse/SearchField";

import { dButtonVariants } from "@/components/ui/button";
export default function NotFound({ locale = "az" }: { locale?: string }) {
  useDocumentHead({ title: "404", noindex: true });
  const { t } = useI18n();

  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center">
      <EmptyState mark="404" as="h1" title={t("StoreBuy.states.notFoundTitle")} message={t("StoreBuy.states.notFoundHint")}>
        <div className="flex w-full flex-col gap-3 sm:min-w-[340px]">
          {locale && <SearchField locale={locale} initial="" className="w-full" />}
          <Link href={`/${locale}`} className={dButtonVariants({ size: "touch", className: "w-full px-6" })}>{t("StoreBuy.states.goHome")}</Link>
        </div>
      </EmptyState>
    </div>
  );
}
