import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { AlertCircle, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useThemeD } from "@/components/ui/use-theme-d"
import { useI18n } from "@/lib/i18n/context"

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

/** Design D: flat tinted box, 10 px radius, no border, fades in; text uses the D status colours. */
const noticeVariantsD = cva("d-fade flex items-start gap-3 rounded-[10px] border border-transparent px-4 py-3 text-sm", {
  variants: {
    tone: {
      info: "bg-muted text-text-2",
      success: "bg-success/10 text-success",
      warning: "bg-warning/10 text-warning-text",
      danger: "bg-destructive/10 text-destructive-text",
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
  /** Shows a close button that calls this, for a message the user can put away. */
  onDismiss?: () => void
}

export const Notice = React.forwardRef<HTMLDivElement, NoticeProps>(
  ({ tone = "info", title, icon, action, onDismiss, className, children, ...props }, ref) => {
    const { t } = useI18n()
    const role = "role" in props ? props.role : tone === "danger" ? "alert" : "status"
    const d = useThemeD()
    const variants = d ? noticeVariantsD : noticeVariants
    // Design D: an error always carries the alert mark.
    const mark = icon ?? (d && tone === "danger" ? <AlertCircle /> : null)
    return (
      <div ref={ref} {...props} role={role} className={cn(variants({ tone }), className)}>
        {mark && (
          <span aria-hidden="true" className="mt-0.5 shrink-0 [&_svg]:size-4">
            {mark}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          {title && <p className="font-semibold">{title}</p>}
          {children && <div>{children}</div>}
        </div>
        {action && <div className="-my-1 shrink-0 self-center">{action}</div>}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t("Aria.close")}
            className="-my-2.5 -mr-2 inline-flex size-11 shrink-0 items-center justify-center self-center rounded-[10px] hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-9 md:-my-1.5"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    )
  },
)
Notice.displayName = "Notice"
