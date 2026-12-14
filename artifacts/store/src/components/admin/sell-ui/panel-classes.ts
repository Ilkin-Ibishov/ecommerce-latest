/**
 * Design D panel classes for the selling and money screens: 16 px radius, a 1 px line, no shadow.
 * `PANEL_MUTED` is the grey surface the boards use for summaries and side panels.
 */
export const PANEL = "rounded-2xl border border-border bg-card p-4 md:p-6";
export const PANEL_MUTED = "rounded-2xl bg-muted p-4 md:p-6";
export const PANEL_TITLE = "text-base font-semibold tracking-[-0.01em] text-ink";
export const PANEL_HINT = "text-sm text-muted-foreground";
/** Secondary button look (white, 1 px control border, 44 px on a phone, 40 px from tablet up). */
export const BUTTON_OUTLINE =
  "d-press inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 md:min-h-10";
/** Main action look: the shop's accent fills it. */
export const BUTTON_ACCENT =
  "d-press inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 md:min-h-10";
/** Small ink-filled chip used for the selected state. */
export const CHIP = "inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm transition-colors";
