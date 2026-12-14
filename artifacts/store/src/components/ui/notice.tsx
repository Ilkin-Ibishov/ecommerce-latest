import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"

/**
 * A message box inside a page or dialog. Danger is the error box the admin uses today
 * ("bg-destructive/10 border border-destructive/20 text-destructive rounded-lg px-4 py-3 text-sm");
 * warning is the amber hint box. Danger is announced at once (role="alert"); the others politely
 * (role="status"). Pass `role` to override, e.g. role={undefined} for a box that is there on load.
 */
const noticeVariants = cva("flex items-start gap-3 rounded-lg border px-4 py-3 text-sm", {
  variants: {
    tone: {
      info: "border-border bg-muted/40 text-foreground",
      success: "border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-400",
      warning: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
      danger: "border-destructive/20 bg-destructive/10 text-destructive",
    },
  },
  defaultVariants: { tone: "info" },
})

/** Design D: flat tinted box, 10 px radius, no border; text uses the D status colours. */
const noticeVariantsD = cva("flex items-start gap-3 rounded-[10px] border border-transparent px-4 py-3 text-sm", {
  variants: {
    tone: {
      info: "bg-muted text-text-2",
      success: "bg-success/10 text-success",
      warning: "bg-warning/10 text-warning",
      danger: "bg-destructive/10 text-destructive",
    },
  },
  defaultVariants: { tone: "info" },
})

export type NoticeTone = NonNullable<VariantProps<typeof noticeVariants>["tone"]>

export interface NoticeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  tone?: NoticeTone
  title?: React.ReactNode
  icon?: React.ReactNode
  /** A button or link at the end of the box, e.g. "Retry". */
  action?: React.ReactNode
}

export const Notice = React.forwardRef<HTMLDivElement, NoticeProps>(
  ({ tone = "info", title, icon, action, className, children, ...props }, ref) => {
    const role = "role" in props ? props.role : tone === "danger" ? "alert" : "status"
    const variants = useThemeD() ? noticeVariantsD : noticeVariants
    return (
      <div ref={ref} {...props} role={role} className={cn(variants({ tone }), className)}>
        {icon && (
          <span aria-hidden="true" className="mt-0.5 shrink-0 [&_svg]:size-4">
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          {title && <p className="font-semibold">{title}</p>}
          {children && <div>{children}</div>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    )
  },
)
Notice.displayName = "Notice"
