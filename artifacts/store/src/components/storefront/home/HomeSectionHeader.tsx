import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";

/** Section title row of the home page: a large tight heading, an optional control and a "view all" link. */
export function HomeSectionHeader({
  title,
  id,
  link,
  children,
}: {
  title: string;
  id?: string;
  link?: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 md:mb-6">
      <h2 id={id} className="text-2xl font-semibold tracking-[-0.03em] text-foreground md:text-[32px] md:leading-tight lg:text-4xl">
        {title}
      </h2>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 max-sm:w-full max-sm:justify-between">
        {children}
        {link && (
          <Link
            href={link.href}
            className="group inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:rounded-md"
          >
            <span className="d-link">{link.label}</span>
            <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-200 ease-d group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
    </div>
  );
}
