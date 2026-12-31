/**
 * Design D class sets shared by the shop window and the shop admin. Buttons are not here: use
 * <Button> or `dButtonVariants()` from components/ui/button.tsx; inputs use `controlVariantsD`.
 */

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Page shell: 1296 px max width, side padding 16 / 24 / 32 px (phone / tablet / desktop). */
export const D_CONTAINER = "mx-auto w-full max-w-[1296px] px-4 md:px-6 lg:px-8";

/** Panel that groups one topic: 16 px radius, 1 px line, no shadow. */
export const D_PANEL = "rounded-2xl border border-border bg-card p-4 md:p-6";
/** Grey panel without a line, for summaries and side panels. */
export const D_PANEL_MUTED = "rounded-2xl bg-muted p-4 md:p-6";
export const D_PANEL_TITLE = "text-base font-semibold tracking-[-0.01em] text-ink";
export const D_PANEL_HINT = "text-[13px] leading-snug text-muted-foreground";

/** Field label above a control and the small hint under it (when <Field> does not fit). */
export const D_LABEL = "mb-1.5 block text-[13px] font-medium text-foreground";
export const D_HINT = "mt-1.5 text-xs text-muted-foreground";

/** Pill chip for filters and quick links: ink fill when selected. */
export function dChip(selected: boolean): string {
  return `d-press inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm ${FOCUS} ${
    selected
      ? "border-foreground bg-foreground font-medium text-background"
      : "border-input bg-background text-foreground hover:border-foreground/40"
  }`;
}

/** A search box's matches under it (product search, earlier customers): one bordered list, a line between rows. */
export const D_RESULT_LIST = "d-fade divide-y divide-border overflow-hidden rounded-[12px] border border-border";
export const D_RESULT_ROW = "flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted md:px-4";
/** The row's one action (Add, Pick): 44 px tall on a phone, 36 px from md. */
export const D_RESULT_ACTION = `d-press min-h-11 rounded-[10px] border border-input bg-background px-3.5 text-sm font-medium text-ink hover:bg-muted md:min-h-9 ${FOCUS}`;

/** Plain list table: no card, 1 px lines between rows. md+: max-h makes sticky headers work (#391). */
export const D_TABLE_WRAP = "overflow-x-auto md:max-h-[75dvh] border-t border-border";
export const D_TABLE = "w-full text-sm";
export const D_THEAD = "border-b border-border";
export const D_TH = "px-3 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-0 md:first:pl-2";
export const D_TR = "border-b border-border transition-colors duration-[var(--d-change,220ms)] motion-reduce:transition-none hover:bg-muted/60";
export const D_TD = "px-3 py-3 align-middle first:pl-0 md:first:pl-2";
