/**
 * Design D class sets for the stock, catalog and settings screens (part "Admin C").
 * One place for the look of buttons, fields and plain list tables so every screen in this part
 * matches: 10 px controls, 44 px touch height, accent only on the main action, ink for selection.
 */

const focus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** The one main action on a screen: filled with the shop's accent. */
export const dBtnPrimary =
  `d-press inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-[18px] text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 ${focus}`;

/** Secondary action: white with a 1 px control border. */
export const dBtnSecondary =
  `d-press inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-foreground hover:border-foreground/30 hover:bg-muted disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 ${focus}`;

/** Quiet text-like action inside lists and panels. */
export const dBtnGhost =
  `d-press inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-sm font-medium text-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 ${focus}`;

/** Destructive secondary action (delete, cancel a receipt). */
export const dBtnDanger =
  `d-press inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-destructive/30 bg-background px-4 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 ${focus}`;

/** Square icon button in table rows; 44 px on phone, 36 px from md. */
export const dIconBtn =
  `d-press inline-flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-foreground md:size-9 disabled:pointer-events-none disabled:opacity-50 ${focus}`;

/** Icon button that deletes. */
export const dIconBtnDanger =
  `d-press inline-flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive md:size-9 disabled:pointer-events-none disabled:opacity-50 ${focus}`;

/** Text input, select and textarea. Focus turns the border to the accent. */
export const dInput =
  "w-full min-h-11 rounded-[10px] border border-input bg-background px-3 text-[15px] text-foreground placeholder:text-subtle transition-colors duration-200 ease-d hover:border-foreground/30 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-[invalid=true]:border-destructive";

/** Field label above an input. */
export const dLabel = "mb-1.5 block text-[13px] font-medium text-foreground";

/** Small hint under a field. */
export const dHint = "mt-1.5 text-xs text-muted-foreground";

/** Pill chip for filters: ink when selected. */
export const dChip = (selected: boolean) =>
  `d-press inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm ${focus} ${
    selected
      ? "border-foreground bg-foreground font-medium text-background"
      : "border-input bg-background text-foreground hover:border-foreground/40"
  }`;

/** Plain list table: no card, 1 px lines between rows. */
export const dTableWrap = "overflow-x-auto border-t border-border";
export const dTable = "w-full text-sm";
export const dThead = "border-b border-border";
export const dTh = "px-3 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-0 md:first:pl-2";
export const dTr = "border-b border-border transition-colors duration-200 hover:bg-muted/60";
export const dTd = "px-3 py-3 align-middle first:pl-0 md:first:pl-2";
