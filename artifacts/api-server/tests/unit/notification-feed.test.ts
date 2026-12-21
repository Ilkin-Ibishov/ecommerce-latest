import { describe, it, expect } from "vitest";
import { getStoreFeed, validateMarkRead, type NotificationRecord, type NotificationTarget } from "../../src/lib/notifications/feed";

describe("notification feed edge cases", () => {
  const notifications: NotificationRecord[] = [
    { id: "n1", content: "Hello", created_at: "2024-01-01T10:00:00Z" },
    { id: "n2", content: "World", created_at: "2024-01-01T11:00:00Z" },
  ];
  const targets: NotificationTarget[] = [
    { notification_id: "n1", store_id: "store-a" },
    { notification_id: "n2", store_id: "store-b" },
  ];

  it("returns unread_count 0 when all targeted notifications are read", () => {
    const feed = getStoreFeed({ storeId: "store-a", notifications, targets, reads: [{ notification_id: "n1", store_id: "store-a" }] });
    expect(feed.items).toHaveLength(1);
    expect(feed.unread_count).toBe(0);
  });

  it("validateMarkRead succeeds for targeted notifications and leaks nothing between missing vs foreign", () => {
    expect(validateMarkRead({ notificationId: "n1", storeId: "store-a", targets, notifications })).toEqual({ success: true });
    const missing = validateMarkRead({ notificationId: "n-missing", storeId: "store-a", targets, notifications });
    const foreign = validateMarkRead({ notificationId: "n2", storeId: "store-a", targets, notifications });
    expect(missing).toEqual(foreign);
    expect(missing).toEqual({ success: false, httpStatus: 404, error: "Notification not found" });
  });
});
