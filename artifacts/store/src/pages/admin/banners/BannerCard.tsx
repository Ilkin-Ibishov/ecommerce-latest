import { ArrowDown, ArrowUp, ImageIcon, Link2, Pencil, Trash2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { dButtonVariants } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import {
  extractProductSlug,
  resolveProductTitle,
  type Banner,
  type BannerProductOption,
} from "./banner-helpers";

interface BannerCardProps {
  banner: Banner;
  index: number;
  total: number;
  canManage: boolean;
  reordering: boolean;
  toggling: boolean;
  deleting: boolean;
  productsBySlug: Map<string, BannerProductOption>;
  onMove: (index: number, direction: -1 | 1) => void;
  onToggleActive: (banner: Banner) => void;
  onEdit: (banner: Banner) => void;
  onDelete: (id: string) => void;
}

function RowIconButton({
  icon: Icon,
  label,
  title,
  disabled,
  danger,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  title: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={label}
      className={dButtonVariants({ variant: danger ? "quietDanger" : "quiet", size: "iconRow" })}
    >
      <Icon size={15} aria-hidden="true" />
    </button>
  );
}

export function BannerCard({
  banner: b,
  index,
  total,
  canManage,
  reordering,
  toggling,
  deleting,
  productsBySlug,
  onMove,
  onToggleActive,
  onEdit,
  onDelete,
}: BannerCardProps) {
  const { t, locale } = useI18n();
  const slug = b.cta_url ? extractProductSlug(b.cta_url) : null;
  const linkedProduct = slug ? productsBySlug.get(slug) : undefined;
  const destinationLabel = linkedProduct
    ? `${t("Admin.Banners.destinationProductPrefix")} ${resolveProductTitle(linkedProduct, locale)}`
    : b.cta_url;

  const busy = reordering || toggling || deleting;
  const scopedLabel = (action: string) => `${action}: ${b.title}`;

  return (
    <article
      className={cn(
        "flex flex-wrap overflow-hidden rounded-xl border bg-card transition-colors sm:flex-nowrap",
        b.active ? "border-border" : "border-border/60 bg-muted/20",
      )}
    >
      <div className="h-24 w-32 shrink-0 overflow-hidden border-r border-border bg-muted sm:h-auto sm:w-40 sm:aspect-[4/3]">
        {b.image_url ? (
          <img
            src={b.image_url}
            alt={b.title}
            className={cn("h-full w-full object-cover", !b.active && "opacity-60")}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
            <ImageIcon size={24} aria-hidden="true" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-secondary px-1.5 text-xs font-semibold tabular-nums text-text-2">
            #{index + 1}
          </span>
          <Badge variant={b.active ? "success" : "neutral"} dot={b.active} size="sm">
            {b.active ? t("Admin.Banners.statusActive") : t("Admin.Banners.statusHidden")}
          </Badge>
        </div>

        <p className={cn("mt-1.5 text-sm font-semibold line-clamp-2 sm:line-clamp-1", !b.active && "text-muted-foreground")}>
          {b.title}
        </p>
        {b.subtitle && (
          <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2 sm:line-clamp-1">
            {b.subtitle}
          </p>
        )}

        {(b.cta_text || destinationLabel) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {b.cta_text && (
              <span>
                {t("Admin.Banners.cta")} <span className="font-medium text-foreground">"{b.cta_text}"</span>
              </span>
            )}
            {b.cta_text && destinationLabel && (
              <span aria-hidden="true" className="text-border">•</span>
            )}
            {destinationLabel && (
              <span className="inline-flex min-w-0 items-center gap-1 break-all sm:break-words">
                <Link2 size={12} aria-hidden="true" className="shrink-0" />
                <span>{destinationLabel}</span>
              </span>
            )}
          </div>
        )}
      </div>

      {canManage && (
        <div className="flex shrink-0 items-center gap-1.5 px-3 max-sm:w-full max-sm:justify-between max-sm:border-t max-sm:border-border max-sm:py-2">
          <div className="flex items-center gap-0.5">
            <RowIconButton
              icon={ArrowUp}
              title={t("Admin.Banners.moveUp")}
              label={scopedLabel(t("Admin.Banners.moveUp"))}
              disabled={busy || index === 0}
              onClick={() => onMove(index, -1)}
            />
            <RowIconButton
              icon={ArrowDown}
              title={t("Admin.Banners.moveDown")}
              label={scopedLabel(t("Admin.Banners.moveDown"))}
              disabled={busy || index === total - 1}
              onClick={() => onMove(index, 1)}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Switch
              checked={b.active}
              disabled={busy}
              onCheckedChange={() => onToggleActive(b)}
              title={b.active ? t("Admin.Banners.deactivate") : t("Admin.Banners.activate")}
              aria-label={scopedLabel(b.active ? t("Admin.Banners.deactivate") : t("Admin.Banners.activate"))}
            />
            <RowIconButton
              icon={Pencil}
              title={t("Admin.Common.edit")}
              label={scopedLabel(t("Admin.Common.edit"))}
              disabled={busy}
              onClick={() => onEdit(b)}
            />
            <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border" />
            <RowIconButton
              icon={Trash2}
              title={t("Admin.Common.delete")}
              label={scopedLabel(t("Admin.Common.delete"))}
              disabled={busy}
              danger
              onClick={() => onDelete(b.id)}
            />
          </div>
        </div>
      )}
    </article>
  );
}
