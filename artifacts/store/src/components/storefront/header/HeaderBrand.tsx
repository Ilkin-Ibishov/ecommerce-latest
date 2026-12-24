import { Link } from "wouter";
import { cn } from "@/lib/utils";

/**
 * The shop's mark: its logo when it has one, otherwise a small accent dot and the shop name
 * (design D header). The dot is the only place the accent shows in the header at rest.
 */
export function HeaderBrand({
  locale,
  storeName,
  logoUrl,
  className,
  onNavigate,
}: {
  locale: string;
  storeName: string;
  logoUrl?: string | null;
  className?: string;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={`/${locale}`}
      onClick={onNavigate}
      className={cn(
        "flex min-w-0 shrink items-center gap-2.5 rounded-[10px] py-1 text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    >
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={storeName}
          width={160}
          height={40}
          className="h-9 w-auto max-w-[42vw] object-contain sm:h-10 md:max-w-[200px]"
        />
      ) : (
        <>
          <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-primary" />
          <span data-store-brand="" className="truncate text-lg font-semibold tracking-[-0.03em] md:text-[22px]">{storeName}</span>
        </>
      )}
    </Link>
  );
}
