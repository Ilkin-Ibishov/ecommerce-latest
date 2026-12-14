import { cn } from "@/lib/utils";

/** A switch row: label and one-line hint on the left, a 44 px track on the right. Ink when on. */
export function FlagSwitch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="group flex min-h-14 cursor-pointer items-center justify-between gap-3 border-b border-border py-2.5 last:border-b-0">
      <span className="min-w-0">
        <span className="block text-[15px] text-foreground">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={cn(
          "relative h-[26px] w-11 shrink-0 rounded-full p-[3px] transition-colors duration-200 ease-d",
          "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
          checked ? "bg-foreground" : "bg-input group-hover:bg-subtle",
        )}
      >
        <span
          className={cn(
            "block size-5 rounded-full bg-background shadow-sm transition-transform duration-200 ease-d motion-reduce:transition-none",
            checked && "translate-x-[18px]",
          )}
        />
      </span>
    </label>
  );
}
