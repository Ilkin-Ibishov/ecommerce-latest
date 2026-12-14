import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Quiet grey panel for "nothing here" moments (Listing and Search boards). */
export function EmptyState({ title, body, children, className, align = "center", titleAs: Title = "h2" }: {
  title: string;
  body?: string;
  children?: ReactNode;
  className?: string;
  align?: "center" | "start";
  /** h1 when the panel is the whole page (e.g. product not found). */
  titleAs?: "h1" | "h2";
}) {
  return (
    <div
      className={cn(
        "d-fade flex flex-col gap-2 rounded-2xl bg-muted px-6 py-10 md:px-10 md:py-12",
        align === "center" ? "items-center text-center" : "items-start text-left",
        className,
      )}
    >
      <Title className="text-lg font-semibold tracking-[-0.01em] md:text-[22px]">{title}</Title>
      {body && <p className="max-w-[560px] text-[15px] leading-relaxed text-muted-foreground">{body}</p>}
      {children && <div className={cn("mt-3 flex flex-wrap gap-2", align === "center" && "justify-center")}>{children}</div>}
    </div>
  );
}
