/** Design D page shell: 1296 px max width, side padding 16 / 24 / 32 px (phone / tablet / desktop). */
export const D_CONTAINER = "mx-auto w-full max-w-[1296px] px-4 md:px-6 lg:px-8";

/** Puts values into a message such as "{count} məhsul". */
export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Main action: filled with the shop's accent colour. */
export const D_BTN_PRIMARY =
  `d-press inline-flex h-12 items-center justify-center gap-2 rounded-[10px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50 ${FOCUS}`;

/** Second action: white with a thin control border. */
export const D_BTN_SECONDARY =
  `d-press inline-flex h-12 items-center justify-center gap-2 rounded-[10px] border border-input bg-background px-5 text-[15px] font-medium text-foreground hover:border-foreground disabled:pointer-events-none disabled:opacity-50 ${FOCUS}`;

/** Square icon button (44 px touch target). */
export const D_ICON_BTN =
  `d-press inline-flex size-11 items-center justify-center rounded-[10px] border border-input bg-background text-foreground hover:border-foreground disabled:pointer-events-none disabled:opacity-40 ${FOCUS}`;
