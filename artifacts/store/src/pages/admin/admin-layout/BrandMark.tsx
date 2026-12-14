import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * The shop's mark in the admin: its logo when it has one, otherwise the first letter of its name
 * on the shop's accent colour. Decorative; the name is always written next to it.
 */
export function BrandMark({ name, logoUrl, className }: { name: string; logoUrl?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase("az") ?? "";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-primary text-[15px] font-semibold text-primary-foreground",
        className,
      )}
    >
      {logoUrl && !broken ? (
        <img src={logoUrl} alt="" className="size-full bg-background object-contain" onError={() => setBroken(true)} />
      ) : (
        initial
      )}
    </span>
  );
}
