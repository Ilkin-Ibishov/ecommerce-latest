import { z } from "zod";

import type { Permission } from "@workspace/common";

/**
 * Inbox pure logic: needs_you items by permission and event unread calculation.
 *
 * Implements M4b spec §4, §6 and design note §3–§5; #538 (rbac-v1.md §10.3) shows each item by permission.
 */

export const NEEDS_YOU_KEYS = [
  "counter_needs_owner",
  "orders_pending",
  "low_stock",
  "holds_overdue",
  "reviews_pending",
] as const;

export type NeedsYouKey = (typeof NEEDS_YOU_KEYS)[number];

/** §10.3: an item shows when the caller holds any of its keys (the owner holds every key). */
export const NEEDS_YOU_PERMISSIONS: Readonly<Record<NeedsYouKey, readonly Permission[]>> = {
  counter_needs_owner: ["discounts.override"],
  orders_pending: ["orders.manage"],
  low_stock: ["stock.view"],
  holds_overdue: ["orders.view", "counter.view"],
  reviews_pending: ["reviews.moderate"],
};

export const needsYouSchema = z.array(
  z.object({
    key: z.string(),
    count: z.number().int().nonnegative(),
  })
);

/** The bell count and the pill counts, from one request. */
export const countResponseSchema = z.object({
  count: z.number().int().nonnegative(),
  needs_you: needsYouSchema,
});

export const inboxEventSchema = z.object({
  id: z.string(),
  kind: z.enum([
    "order_created",
    "counter_sale_voided",
    "counter_sale_mismatch",
    "stocktake_posted",
    "till_correction",
    "self_delivery_on",
    "delivery_failed",
    "refused_at_delivery",
  ]),
  time: z.string(),
  actor_id: z.string().nullable(),
  actor_name: z.string().nullable(),
  unread: z.boolean(),
  order_id: z.string().optional().nullable(),
  customer_name: z.string().optional().nullable(),
  sale_number: z.number().int().optional().nullable(),
  void_reason: z.string().optional().nullable(),
  total_mismatch: z.boolean().optional().nullable(),
  price_mismatch: z.boolean().optional().nullable(),
  reservation_override: z.boolean().optional().nullable(),
  mismatch_flags: z.array(z.string()).optional().nullable(),
  stocktake_number: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
  sku: z.string().optional().nullable(),
  units: z.number().optional().nullable(),
  link: z.string().optional().nullable(),
});

export const inboxResponseSchema = z.object({
  needs_you: needsYouSchema,
  events: z.array(inboxEventSchema).nullable(),
  seen_at: z.string().nullable(),
  events_total: z.number().int().nonnegative().nullable().optional(),
  events_page: z.number().int().positive().nullable().optional(),
  events_limit: z.number().int().positive().nullable().optional(),
  latest_event_time: z.string().nullable().optional(),
});

export type RawInboxEvent = z.infer<typeof inboxEventSchema>;

/** The needs_you items the caller sees, in display order; `has` answers whether the caller holds a key. */
export function itemsFor(has: (permission: Permission) => boolean): NeedsYouKey[] {
  return NEEDS_YOU_KEYS.filter((key) => NEEDS_YOU_PERMISSIONS[key].some(has));
}

export interface BaseInboxEvent {
  time: string | Date;
  actor_id?: string | null;
  actorId?: string | null;
  [key: string]: unknown;
}

export function markUnread<T extends BaseInboxEvent>(
  events: T[],
  marker: string | Date | null | undefined,
  userId: string,
  now: Date = new Date()
): (T & { unread: boolean })[] {
  const cutoffMs = marker
    ? new Date(marker).getTime()
    : now.getTime() - 14 * 24 * 60 * 60 * 1000;

  return events.map((event) => {
    const eventTimeMs = new Date(event.time).getTime();
    const actor = event.actor_id !== undefined ? event.actor_id : event.actorId ?? null;
    const isOwnAction = actor !== null && actor !== undefined && actor === userId;
    const isNewer = eventTimeMs > cutoffMs;
    const unread = isNewer && !isOwnAction;

    return {
      ...event,
      unread,
    };
  });
}
