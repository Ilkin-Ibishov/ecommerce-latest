import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/context";
import type { TillChannel } from "./payment-channels-till";

/** U3: POS terminal selector (bank name prominent, last-used device badge); hidden when <= 1 terminal. */
export function TerminalSelector({
  terminals,
  terminalId,
  lastTerminalId,
  onSelectTerminal,
  disabled,
}: {
  terminals: TillChannel[];
  terminalId: string | null;
  lastTerminalId: string | null;
  onSelectTerminal: (id: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  if (terminals.length <= 1) return null;
  return (
    <fieldset className="space-y-1.5" disabled={disabled}>
      <legend className="text-xs font-medium text-muted-foreground">{t("Admin.Counter.terminalPickLabel")}</legend>
      <div className="grid gap-1.5">
        {terminals.map((term) => {
          const selected = term.id === terminalId;
          return (
            <button
              key={term.id}
              type="button"
              onClick={() => onSelectTerminal(term.id)}
              aria-pressed={selected}
              className={`d-press flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm ${
                selected ? "border-2 border-foreground bg-background" : "border-border bg-background/70"
              }`}
            >
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{term.bank_name}</span>
                {term.label !== term.bank_name && (
                  <span className="block text-xs text-muted-foreground">{term.label}</span>
                )}
              </span>
              {term.id === lastTerminalId && (
                <Badge variant="neutral">{t("Admin.Counter.terminalLastUsed")}</Badge>
              )}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
