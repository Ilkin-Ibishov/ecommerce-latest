import { useSyncExternalStore } from "react";
import { readStored, removeStored, writeStored } from "@/lib/safe-storage";

/**
 * #913: the cart's "Bu sifariş hədiyyədir" switch and the checkout's "Hədiyyə kimi göndər" switch are one choice,
 * kept on this device until the order is placed. Both read and write it here, so turning one off turns the other off.
 * The checkout offers the gift only while the shop has the module on, so a stored "on" alone never makes a gift.
 */
const GIFT_INTENT_KEY = "gift_intent";
const listeners = new Set<() => void>();

const isTrue = (value: unknown): value is true => value === true;

export function readGiftIntent(): boolean {
  return readStored(GIFT_INTENT_KEY, isTrue) ?? false;
}

export function setGiftIntent(on: boolean): void {
  if (on) writeStored(GIFT_INTENT_KEY, true);
  else removeStored(GIFT_INTENT_KEY);
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** The shared choice and its setter, for the cart sheet. */
export function useGiftIntent(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, readGiftIntent, () => false), setGiftIntent];
}
