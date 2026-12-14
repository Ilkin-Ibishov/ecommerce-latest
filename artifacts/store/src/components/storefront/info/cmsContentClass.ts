/**
 * Readable typography for admin-written CMS HTML (Info board: 17px / 1.6, 680px column).
 * The typography plugin is not loaded in index.css, so descendant variants are used instead of `prose`.
 */
export const cmsContentClass = [
  "max-w-[680px] text-[17px] leading-[1.6] text-text-2 [overflow-wrap:anywhere]",
  "[&>*:first-child]:mt-0",
  "[&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-[22px] [&_h2]:font-bold [&_h2]:leading-snug [&_h2]:tracking-tight [&_h2]:text-ink",
  "[&_h3]:mt-8 [&_h3]:mb-2 [&_h3]:text-[19px] [&_h3]:font-bold [&_h3]:text-ink",
  "[&_h4]:mt-6 [&_h4]:mb-2 [&_h4]:text-[17px] [&_h4]:font-semibold [&_h4]:text-ink",
  "[&_p]:my-4",
  "[&_a]:font-medium [&_a]:text-ink [&_a]:underline [&_a]:decoration-input [&_a]:underline-offset-4 [&_a:hover]:decoration-ink",
  "[&_strong]:font-semibold [&_strong]:text-ink",
  "[&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1.5 [&_li]:pl-1 [&_li::marker]:text-subtle",
  "[&_blockquote]:my-6 [&_blockquote]:rounded-r-[10px] [&_blockquote]:border-l-4 [&_blockquote]:border-primary [&_blockquote]:bg-muted [&_blockquote]:px-5 [&_blockquote]:py-3",
  "[&_img]:my-8 [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-2xl",
  "[&_hr]:my-10 [&_hr]:border-border",
  "[&_table]:my-6 [&_table]:block [&_table]:w-full [&_table]:overflow-x-auto [&_table]:text-[15px]",
  "[&_th]:border-b [&_th]:border-border [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-ink",
  "[&_td]:border-b [&_td]:border-border [&_td]:px-3 [&_td]:py-2",
].join(" ");
