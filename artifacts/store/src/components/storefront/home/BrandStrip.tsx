import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { getProxyLogoUrl } from "@/lib/image-proxy";

export interface BrandEntry {
  id: string;
  name: string;
  logo_url: string;
  sort_order: number;
}

/**
 * Brand logos strip. Same rules as before: five or more brands scroll as a marquee (the list is
 * doubled so the loop is seamless), fewer sit centred; a logo that fails to load hides its link.
 * D look: quiet greyscale logos between two hairlines, faded at the edges.
 */
export function BrandStrip({ brands, locale }: { brands: BrandEntry[]; locale: string }) {
  const { t } = useI18n();
  const marquee = brands.length >= 5;
  // While the list loads (or when it is empty) nothing shows, as before.
  if (brands.length === 0) return null;
  return (
    <section
      aria-label={t("StoreChrome.home.brands")}
      className="overflow-hidden border-y border-border py-5 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)] md:py-7"
    >
      <div className={marquee ? "animate-marquee flex items-center" : "flex items-center justify-center flex-wrap gap-y-2"} style={marquee ? { width: "max-content" } : undefined}>
        {(marquee ? [...brands, ...brands] : brands).map((b, i) => (
          <Link
            key={`${b.name}-${i}`}
            href={`/${locale}/products?brand=${encodeURIComponent(b.name)}`}
            className="mx-5 flex h-10 w-24 shrink-0 items-center justify-center rounded-md opacity-60 grayscale transition-[opacity,filter] duration-200 ease-d hover:opacity-100 hover:grayscale-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:mx-8 sm:h-12 sm:w-28"
            title={b.name}
            aria-hidden={marquee && i >= brands.length ? true : undefined}
            tabIndex={marquee && i >= brands.length ? -1 : undefined}
          >
            <img
              src={getProxyLogoUrl(b.logo_url, 224)}
              alt={b.name}
              className="max-h-full max-w-full object-contain"
              loading="lazy"
              decoding="async"
              onError={(e) => {
                // A proxy failure falls back to the original once; a broken original hides the link (req 5.8).
                if (e.currentTarget.getAttribute("src") !== b.logo_url) {
                  e.currentTarget.setAttribute("src", b.logo_url);
                  return;
                }
                const link = e.currentTarget.closest("a");
                if (link) link.style.display = "none";
              }}
            />
          </Link>
        ))}
      </div>
    </section>
  );
}
