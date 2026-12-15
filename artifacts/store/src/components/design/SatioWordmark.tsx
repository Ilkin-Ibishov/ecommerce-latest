import { cn } from "@/lib/utils";

/**
 * Satio wordmark ("satıo" in Outfit Bold with the amber coin dot above dotless "ı"),
 * shared by the store admin sign-in and platform sign-in screens (04-Satio-brend-qaralamasi).
 */
export function SatioWordmark({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={label}
      style={{ fontFamily: "'Outfit', 'Geologica', system-ui, sans-serif" }}
      className={cn("inline-flex items-end font-bold leading-none tracking-[-0.02em]", className)}
    >
      sat
      <span className="relative inline-block">
        ı
        <span
          aria-hidden="true"
          className="satio-coin absolute left-1/2 -top-[0.02em] -ml-[0.13em] size-[0.26em] rounded-full"
        />
      </span>
      o
    </span>
  );
}
