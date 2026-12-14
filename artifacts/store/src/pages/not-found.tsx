import { Link } from "wouter";
import { useDocumentHead } from "@/lib/useDocumentHead";
import { useI18n } from "@/lib/i18n/context";
import { EmptyState, stateActionPrimary } from "@/components/storefront/states/EmptyState";

export default function NotFound({ locale = "az" }: { locale?: string }) {
  useDocumentHead({ title: "404", noindex: true });
  const { t } = useI18n();

  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center">
      <EmptyState mark="404" as="h1" title={t("StoreBuy.states.notFoundTitle")} message={t("StoreBuy.states.notFoundHint")}>
        <Link href={`/${locale}`} className={stateActionPrimary}>{t("StoreBuy.states.goHome")}</Link>
      </EmptyState>
    </div>
  );
}
