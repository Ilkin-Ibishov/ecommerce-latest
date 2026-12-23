import { cn } from "@/lib/utils";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages/schema";
import type { InboxEvent } from "./types";
import { formatDateTime } from "@/lib/format-date";
import { Pagination } from "@/components/admin/Pagination";

interface HappenedSectionProps {
  events: InboxEvent[];
  page?: number;
  totalPages?: number;
  buildHref?: (page: number) => string;
}

function renderEventText(event: InboxEvent, t: (key: MessageKey) => string): string {
  switch (event.kind) {
    case "order_created": {
      const name = event.customer_name || t("Notifications.unknownCustomer");
      const id = event.order_id || "";
      return t("Notifications.eventOrder")
        .replace("{name}", name)
        .replace("{id}", id);
    }
    case "counter_sale_voided": {
      const name = event.actor_name || t("Notifications.unknownStaff");
      const number =
        event.sale_number !== undefined && event.sale_number !== null
          ? String(event.sale_number)
          : "-";
      const reason = event.void_reason || "-";
      return t("Notifications.eventVoid")
        .replace("{name}", name)
        .replace("{number}", number)
        .replace("{reason}", reason);
    }
    case "counter_sale_mismatch": {
      const name = event.actor_name || t("Notifications.unknownStaff");
      const number =
        event.sale_number !== undefined && event.sale_number !== null
          ? String(event.sale_number)
          : "-";
      const flagLabels = (event.mismatch_flags || []).map((f) => {
        if (f === "total_mismatch") return t("Notifications.flagTotalMismatch");
        if (f === "price_mismatch") return t("Notifications.flagPriceMismatch");
        if (f === "reservation_override") return t("Notifications.flagReservationOverride");
        return f;
      });
      return t("Notifications.eventMismatch")
        .replace("{name}", name)
        .replace("{number}", number)
        .replace("{flags}", flagLabels.join(", "));
    }
    case "stocktake_posted": {
      const name = event.actor_name || t("Notifications.unknownStaff");
      const number = event.stocktake_number || "-";
      const title = event.title || "";
      return t("Notifications.eventStocktake")
        .replace("{name}", name)
        .replace("{number}", number)
        .replace("{title}", title);
    }
    case "till_correction": {
      const name = event.actor_name || t("Notifications.unknownStaff");
      const units = event.units ?? 0;
      return t("Notifications.eventTillCorrection")
        .replace("{name}", name)
        .replace("{sku}", event.sku || "-")
        .replace("{units}", `${units > 0 ? "+" : ""}${units}`);
    }
    case "self_delivery_on":
      // #494 (E-09): the last courier left with orders waiting; self-delivery turned on by itself.
      return t("Notifications.eventSelfDeliveryOn").replace("{count}", String(event.units ?? 0));
    case "delivery_failed":
      return t("Notifications.eventDeliveryFailed")
        .replace("{name}", event.customer_name || t("Notifications.unknownCustomer"))
        .replace("{id}", event.order_id || "");
    case "refused_at_delivery":
      return t("Notifications.eventRefusedAtDelivery")
        .replace("{name}", event.customer_name || t("Notifications.unknownCustomer"))
        .replace("{id}", event.order_id || "");
    default:
      return "";
  }
}

export function HappenedSection({ events, page = 1, totalPages = 1, buildHref }: HappenedSectionProps) {
  const { t, locale } = useI18n();

  return (
    <section className="space-y-3" aria-labelledby="happened-heading">
      <div className="flex items-center justify-between">
        <h2 id="happened-heading" className="text-lg font-semibold tracking-[-0.02em] text-ink">
          {t("Notifications.happenedTitle")}
        </h2>
      </div>

      {events.length === 0 ? (
        <div className="rounded-2xl bg-muted p-6 text-center text-sm text-muted-foreground">
          {t("Notifications.happenedEmpty")}
        </div>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {events.map((event) => {
            const text = renderEventText(event, t);
            const content = (
              <article
                className={cn(
                  "relative px-4 py-3.5 transition-colors duration-[120ms] md:px-5",
                  event.unread ? "bg-primary/5" : "",
                  event.link && "hover:bg-muted/60",
                )}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {event.unread && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                          <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                          {t("Notifications.unread")}
                        </span>
                      )}
                      <time className="text-xs text-muted-foreground" dateTime={event.time}>
                        {formatDateTime(event.time)}
                      </time>
                    </div>
                    <p className={cn("text-sm leading-snug", event.unread ? "font-semibold text-ink" : "text-text-2")}>{text}</p>
                  </div>
                </div>
              </article>
            );

            if (event.link) {
              return (
                <Link
                  key={event.id}
                  href={event.link}
                  className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {content}
                </Link>
              );
            }
            return <div key={event.id}>{content}</div>;
          })}
        </div>
      )}

      {buildHref && totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} buildHref={buildHref} />
      )}
    </section>
  );
}
