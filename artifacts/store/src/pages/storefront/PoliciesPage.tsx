import { InfoLayout } from "@/components/storefront/info/InfoLayout";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { useDeliveryOptions } from "@/lib/delivery";
import { usePageTitle } from "@/lib/usePageTitle";
import { formatAzn } from "@/lib/format-money";
import { Skeleton } from "@/components/ui/skeleton";
import { D_PANEL_MUTED } from "@/lib/design/d-classes";
import { cn } from "@/lib/utils";

const DELIVERY_CONTENT: Record<string, { title: string; legacyEta: string; points: string[] }> = {
  az: {
    title: "Çatdırılma Məlumatı",
    legacyEta: "Çatdırılma müddəti: adətən 1-3 iş günü.",
    points: [
      "Çatdırılma yalnız Azərbaycan ərazisini əhatə edir.",
      "Ödəniş çatdırılma zamanı nağd şəkildə həyata keçirilir (AZN).",
      "Minimum sifariş məbləği yoxdur.",
      "Sifariş yola düşəndə WhatsApp-a bildiriş və (hesabınız varsa) izləmə linki göndəririk.",
    ],
  },
  ru: {
    title: "Информация о доставке",
    legacyEta: "Срок доставки: обычно 1-3 рабочих дня.",
    points: [
      "Доставка осуществляется только по территории Азербайджана.",
      "Оплата производится наличными при доставке (AZN).",
      "Минимальная сумма заказа отсутствует.",
      "Когда заказ отправляется, мы присылаем сообщение в WhatsApp (со ссылкой для отслеживания, если у вас есть аккаунт).",
    ],
  },
  en: {
    title: "Delivery Information",
    legacyEta: "Delivery time: usually 1-3 business days.",
    points: [
      "Delivery covers Azerbaijan territory only.",
      "Payment is made in cash upon delivery (AZN).",
      "No minimum order amount.",
      "When your order is on the way, we send a WhatsApp update (with a tracking link if you have an account).",
    ],
  },
};

const RETURNS_CONTENT: Record<string, { title: string; points: string[] }> = {
  az: { title: "Qaytarma Siyasəti", points: ["Məhsullar çatdırılmadan 24 saat ərzində qaytarıla bilər.", "Məhsul orijinal qablaşdırmada olmalıdır.", "Zədəli məhsullar dərhal əvəzlənir.", "Qaytarma üçün WhatsApp vasitəsilə əlaqə saxlayın."] },
  ru: { title: "Политика возврата", points: ["Товары можно вернуть в течение 24 часов после доставки.", "Товар должен быть в оригинальной упаковке.", "Поврежденные товары заменяются немедленно.", "Для возврата свяжитесь через WhatsApp."] },
  en: { title: "Returns Policy", points: ["Products can be returned within 24 hours of delivery.", "Product must be in original packaging.", "Damaged products are replaced immediately.", "Contact us via WhatsApp for returns."] },
};

const TERMS_CONTENT: Record<string, { title: string; body: string }> = {
  az: { title: "İstifadə Şərtləri", body: "Bu saytı istifadə etməklə aşağıdakı şərtləri qəbul edirsiniz.\n\n**1. Xidmətlərimiz**\nSaytımız Azərbaycan daxilindəki müştərilərə məhsul satışı xidməti göstərir.\n\n**2. Ödəniş**\nBütün sifarişlər 'çatdırılmada ödəniş' prinsipi ilə həyata keçirilir.\n\n**3. Çatdırılma**\nÇatdırılma yalnız Azərbaycan ərazisini əhatə edir.\n\n**4. Məxfilik**\nŞəxsi məlumatlarınız yalnız sifarişin icrasında istifadə olunur." },
  ru: { title: "Условия использования", body: "Используя этот сайт, вы принимаете следующие условия.\n\n**1. Наши услуги**\nНаш сайт предоставляет услуги по продаже товаров покупателям в Азербайджане.\n\n**2. Оплата**\nВсе заказы оплачиваются по принципу 'оплата при доставке'.\n\n**3. Доставка**\nДоставка осуществляется только по территории Азербайджана.\n\n**4. Конфиденциальность**\nВаши личные данные используются только для выполнения заказа." },
  en: { title: "Terms of Service", body: "By using this site, you agree to the following terms.\n\n**1. Our Services**\nOur site provides product sales services to customers within Azerbaijan.\n\n**2. Payment**\nAll orders are processed on a 'cash on delivery' basis.\n\n**3. Delivery**\nDelivery covers Azerbaijan territory only.\n\n**4. Privacy**\nYour personal data is used only to fulfill your order." },
};

function PointList({ points }: { points: string[] }) {
  return (
    <ol className="space-y-3">
      {points.map((point, i) => (
        <li key={i} className="d-rise flex items-start gap-4 rounded-2xl bg-muted p-4 sm:p-5" style={{ ["--i" as string]: i }}>
          <span aria-hidden="true" className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-background text-[13px] font-bold text-ink">
            {i + 1}
          </span>
          <p className="pt-0.5 text-[17px] leading-[1.6] text-text-2">{point}</p>
        </li>
      ))}
    </ol>
  );
}

function formatThreshold(value: number, t: (key: string) => string): string {
  return t("TrustBadges.freeDeliverySubtitle").replace(
    "{amount}",
    Number.isInteger(value) ? String(value) : value.toFixed(2),
  );
}

function formatEta(min: number | null, max: number | null, t: (key: string) => string): string | null {
  if (min === null && max === null) return null;
  if (min === null || max === null || min === max) {
    return t("Delivery.etaOne").replace("{days}", String(min ?? max));
  }
  return t("Delivery.eta").replace("{min}", String(min)).replace("{max}", String(max));
}

export function DeliveryPage({ locale }: { locale: string }) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const delivery = useDeliveryOptions("");
  usePageTitle(locale, t("StoreBuy.info.delivery"));
  const page = DELIVERY_CONTENT[locale] ?? DELIVERY_CONTENT.en;

  const hasMethods = !delivery.loading && delivery.hasMethods && delivery.methods.length > 0;
  const feeNum = settings.delivery_fee_azn !== null && settings.delivery_fee_azn !== undefined
    ? Number(settings.delivery_fee_azn)
    : null;
  const feeValue = feeNum !== null
    ? feeNum === 0
      ? t("Checkout.free")
      : formatAzn(feeNum)
    : t("Checkout.deliveryToldAtConfirmation");

  const thresholdNum = settings.free_delivery_threshold_azn !== null && settings.free_delivery_threshold_azn !== undefined
    ? Number(settings.free_delivery_threshold_azn)
    : null;
  const freeValue = thresholdNum !== null && thresholdNum > 0 ? formatThreshold(thresholdNum, t) : "—";
  const points = delivery.loading || hasMethods ? page.points : [page.points[0], page.legacyEta, ...page.points.slice(1)];

  return (
    <InfoLayout locale={locale} title={page.title}>
      {delivery.loading ? (
        <div className="mb-6 space-y-2.5" role="status" aria-label={t("Common.loading")}>
          <Skeleton className="h-[72px] w-full rounded-2xl" />
          <Skeleton className="h-[72px] w-full rounded-2xl" />
        </div>
      ) : hasMethods ? (
        <div className="mb-6 space-y-3">
          <ul className="space-y-2.5" aria-label={t("Delivery.methodLegend")}>
            {delivery.methods.map((m) => {
              const price = Number(m.price);
              const freeOver = m.free_over !== null && m.free_over !== undefined ? Number(m.free_over) : null;
              const eta = formatEta(m.eta_min_days, m.eta_max_days, t);
              const details = [
                m.is_pickup ? t("Delivery.pickup") : null,
                eta,
                freeOver !== null && freeOver > 0 ? formatThreshold(freeOver, t) : null,
              ].filter(Boolean);
              return (
                <li key={m.id} className={cn(D_PANEL_MUTED, "flex items-center justify-between gap-4 p-4 md:p-5")}>
                  <div className="min-w-0">
                    <p className="text-[16px] font-semibold text-ink">{m.name}</p>
                    {details.length > 0 && (
                      <p className="mt-0.5 text-[13px] text-muted-foreground">{details.join(" · ")}</p>
                    )}
                  </div>
                  <span className={cn("tabular shrink-0 text-lg font-bold tracking-tight", price === 0 ? "text-success" : "text-ink")}>
                    {price === 0 ? t("Delivery.free") : formatAzn(price)}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className={cn(D_PANEL_MUTED, "flex items-center justify-between gap-4 p-4 md:p-5")}>
            <span className="text-[13px] text-muted-foreground">{t("StoreBuy.checkout.paymentTitle")}</span>
            <span className="text-base font-bold tracking-tight text-ink">{t("StoreBuy.checkout.payOnDelivery")}</span>
          </div>
        </div>
      ) : (
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className={cn(D_PANEL_MUTED, "flex flex-col gap-1 p-4 md:p-5")}>
            <span className="text-[13px] text-muted-foreground">{t("Checkout.delivery")}</span>
            <span className="tabular text-lg font-bold tracking-tight text-ink">{feeValue}</span>
          </div>
          <div className={cn(D_PANEL_MUTED, "flex flex-col gap-1 p-4 md:p-5")}>
            <span className="text-[13px] text-muted-foreground">{t("TrustBadges.freeDelivery")}</span>
            <span className="tabular text-lg font-bold tracking-tight text-ink">{freeValue}</span>
          </div>
          <div className={cn(D_PANEL_MUTED, "flex flex-col gap-1 p-4 md:p-5")}>
            <span className="text-[13px] text-muted-foreground">{t("StoreBuy.checkout.paymentTitle")}</span>
            <span className="text-lg font-bold tracking-tight text-ink">{t("StoreBuy.checkout.payOnDelivery")}</span>
          </div>
        </div>
      )}
      <PointList points={points} />
    </InfoLayout>
  );
}

export function ReturnsPage({ locale }: { locale: string }) {
  const { t } = useI18n();
  usePageTitle(locale, t("StoreBuy.info.returns"));
  const page = RETURNS_CONTENT[locale] ?? RETURNS_CONTENT.en;
  return (
    <InfoLayout locale={locale} title={page.title}>
      <PointList points={page.points} />
    </InfoLayout>
  );
}

export function TermsPage({ locale }: { locale: string }) {
  const { t } = useI18n();
  usePageTitle(locale, t("StoreBuy.info.terms"));
  const page = TERMS_CONTENT[locale] ?? TERMS_CONTENT.en;
  return (
    <InfoLayout locale={locale} title={page.title}>
      <div className="space-y-6">
        {page.body.split("\n\n").map((para, i) => {
          const match = /^\*\*(.+?)\*\*\n?([\s\S]*)$/.exec(para);
          if (!match) return <p key={i} className="text-[17px] leading-[1.6] text-text-2">{para.replace(/\*\*/g, "")}</p>;
          return (
            <section key={i}>
              <h2 className="text-[20px] font-bold tracking-tight text-ink">{match[1]}</h2>
              {match[2] && <p className="mt-2 text-[17px] leading-[1.6] text-text-2">{match[2].replace(/\*\*/g, "")}</p>}
            </section>
          );
        })}
      </div>
    </InfoLayout>
  );
}
