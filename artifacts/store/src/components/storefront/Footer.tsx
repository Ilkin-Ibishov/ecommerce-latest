import { apiFetch } from "@/lib/api-client";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Phone, MapPin, Mail, Instagram, Facebook, Send, Clock } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { useSettings } from "@/lib/settings/context";
import { resolveNavPages } from "@/lib/nav-pages";
import { cn } from "@/lib/utils";
import { FooterColumn } from "./footer/FooterColumn";
import { STORE_CONTAINER } from "./header/header-styles";

interface FooterPage {
  id: string;
  slug: string;
  title: string;
  show_in_footer: boolean;
  sort_order: number;
}

const LINK = "d-link inline-block py-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:text-foreground";
const SOCIAL =
  "d-press grid h-10 w-10 place-items-center rounded-full border border-input text-foreground hover:bg-muted " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Calm D footer: brand and contacts, three link columns (folding on phones), a quiet bottom line. */
export default function StorefrontFooter({ locale }: { locale: string }) {
  const { t } = useI18n();
  const { settings, getStoreName, getWorkingHours, getFooterText } = useSettings();
  const [footerPages, setFooterPages] = useState<FooterPage[]>([]);

  const storeName = getStoreName(locale);
  const workingHours = getWorkingHours(locale);
  const footerText = getFooterText(locale);

  // Fetch footer pages (published pages with show_in_footer = true)
  useEffect(() => {
    apiFetch(`/pages?locale=${locale}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(async (pages: FooterPage[]) => {
        const filtered = pages
          .filter((p) => p.show_in_footer)
          .sort((a, b) => a.sort_order - b.sort_order);
        const needsFallback = filtered.some((p) => !p.title?.trim());
        let fallbackPages: FooterPage[] = [];
        if (needsFallback) {
          const fallbackLocale = locale === "az" ? "en" : "az";
          try {
            const fbRes = await apiFetch(`/pages?locale=${fallbackLocale}`);
            if (fbRes.ok) fallbackPages = await fbRes.json();
          } catch {
            // ignore fallback fetch failure
          }
        }
        setFooterPages(resolveNavPages(filtered, fallbackPages));
      })
      .catch(() => {
        // Silently fail — footer pages are non-critical
        setFooterPages([]);
      });
  }, [locale]);

  // Contact fields — only render if non-null, non-empty
  const phone = settings.contact?.phone || "";
  const email = settings.contact?.email || "";
  const address = settings.contact?.address || "";

  // Social links — only render non-empty URLs starting with https://
  const socialLinks = settings.contact?.social_links ?? {};
  const instagramUrl = socialLinks.instagram && socialLinks.instagram.startsWith("https://") ? socialLinks.instagram : null;
  const facebookUrl = socialLinks.facebook && socialLinks.facebook.startsWith("https://") ? socialLinks.facebook : null;
  const telegramUrl = socialLinks.telegram && socialLinks.telegram.startsWith("https://") ? socialLinks.telegram : null;
  const hasSocialLinks = instagramUrl || facebookUrl || telegramUrl;
  const visiblePages = footerPages.filter((page) => page.title);

  const logoUrl = settings.logo_url;

  return (
    <footer className="mt-16 w-full max-w-full overflow-x-clip border-t border-border bg-background pb-[calc(4rem+env(safe-area-inset-bottom))] text-sm md:mt-24 md:pb-0">
      <div className={cn(STORE_CONTAINER, "pt-10 md:pt-14")}>
        <div className="grid gap-8 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] md:gap-8">

          {/* Brand column */}
          <div className="flex flex-col gap-3 pb-2 md:pb-0">
            {logoUrl ? (
              <img src={logoUrl} alt={storeName} className="h-10 w-auto self-start object-contain" />
            ) : (
              <p className="flex items-center gap-2.5 text-[22px] font-semibold tracking-[-0.03em] text-foreground">
                <span aria-hidden="true" className="h-3 w-3 rounded-full bg-primary" />
                {storeName}
              </p>
            )}
            <p className="max-w-[22rem] leading-relaxed text-muted-foreground">
              {footerText || t("StoreChrome.footer.tagline")}
            </p>
            {hasSocialLinks && (
              <div className="mt-1 flex items-center gap-2">
                {instagramUrl && (
                  <a href={instagramUrl} target="_blank" rel="noreferrer" aria-label="Instagram" className={SOCIAL}>
                    <Instagram size={17} strokeWidth={1.75} />
                  </a>
                )}
                {facebookUrl && (
                  <a href={facebookUrl} target="_blank" rel="noreferrer" aria-label="Facebook" className={SOCIAL}>
                    <Facebook size={17} strokeWidth={1.75} />
                  </a>
                )}
                {telegramUrl && (
                  <a href={telegramUrl} target="_blank" rel="noreferrer" aria-label="Telegram" className={SOCIAL}>
                    <Send size={17} strokeWidth={1.75} />
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="-mt-2 md:mt-0 md:contents">
            <FooterColumn title={t("Footer.store")}>
              <ul className="flex flex-col">
                <li><Link href={`/${locale}/products`} className={LINK}>{t("Footer.allProducts")}</Link></li>
                <li><Link href={`/${locale}/categories`} className={LINK}>{t("Footer.categories")}</Link></li>
                <li><Link href={`/${locale}/products?sale=true`} className={LINK}>{t("Footer.discountedProducts")}</Link></li>
                <li><Link href={`/${locale}/products?deal=true`} className={LINK}>{t("Footer.dealOfDay")}</Link></li>
              </ul>
            </FooterColumn>

            {/* Info column — dynamically generated from pages with show_in_footer */}
            {visiblePages.length > 0 && (
              <FooterColumn title={t("Footer.info")}>
                <ul className="flex flex-col">
                  {visiblePages.map((page) => (
                    <li key={page.id}>
                      <Link href={`/${locale}/page/${page.slug}`} className={LINK} aria-label={page.title || page.slug}>
                        {page.title || page.slug}
                      </Link>
                    </li>
                  ))}
                </ul>
              </FooterColumn>
            )}

            {/* Contact column — omit empty fields */}
            {(phone || email || address || workingHours) && (
              <FooterColumn title={t("Footer.contact")}>
                <ul className="flex flex-col gap-2.5 text-muted-foreground">
                  {phone && (
                    <li className="flex items-start gap-2.5">
                      <Phone size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-foreground" />
                      <a href={`tel:${phone.replace(/\s+/g, "")}`} className="d-link tabular hover:text-foreground">{phone}</a>
                    </li>
                  )}
                  {email && (
                    <li className="flex items-start gap-2.5">
                      <Mail size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-foreground" />
                      <a href={`mailto:${email}`} className="d-link break-all hover:text-foreground">{email}</a>
                    </li>
                  )}
                  {address && (
                    <li className="flex items-start gap-2.5">
                      <MapPin size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-foreground" />
                      <span>{address}</span>
                    </li>
                  )}
                  {workingHours && (
                    <li className="flex items-start gap-2.5">
                      <Clock size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-foreground" />
                      <span>{workingHours}</span>
                    </li>
                  )}
                </ul>
              </FooterColumn>
            )}
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-1.5 border-t border-border py-6 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between md:mt-14">
          <span>© {new Date().getFullYear()} {storeName}. {t("Footer.allRightsReserved")}</span>
          <span>{t("Footer.paymentOnDelivery")}</span>
        </div>
      </div>
    </footer>
  );
}
