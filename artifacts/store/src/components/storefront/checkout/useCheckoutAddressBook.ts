import { useEffect, useRef, useState } from "react";
import { useAddressBook, type SavedAddress } from "@/lib/hooks/useAddressBook";

/**
 * #501 (spec FR-20): saved addresses at checkout. The default one is picked once the list loads, so a returning
 * customer checks out without typing; picking a card fills the city, the address and the details through `apply`.
 * Typing over a picked address, or changing the city, turns it into a new one (`detach`), which "Save this address"
 * (on by default) keeps. The default is only filled in while `canPrefill` says the address field is still empty,
 * so an address the customer already typed is never overwritten when the list arrives late.
 */
export function useCheckoutAddressBook(
  enabled: boolean,
  apply: (address: SavedAddress) => void,
  canPrefill: () => boolean = () => true,
  initialSavedId = "",
) {
  const book = useAddressBook(enabled);
  const [savedId, setSavedId] = useState(initialSavedId);
  const [saveNew, setSaveNew] = useState(true);
  const [label, setLabel] = useState("");
  const pickedDefault = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const canPrefillRef = useRef(canPrefill);
  canPrefillRef.current = canPrefill;

  useEffect(() => {
    if (!enabled || !book.loadedOnce || book.loading || book.loadFailed) return;
    if (savedId) {
      pickedDefault.current = true;
      // Clear stale persisted selection if the saved address was deleted elsewhere.
      if (!book.addresses.some((a) => a.id === savedId)) setSavedId("");
      return;
    }
    if (pickedDefault.current || book.addresses.length === 0) return;
    pickedDefault.current = true;
    if (!canPrefillRef.current()) return;
    const preferred = book.addresses.find((a) => a.is_default) ?? book.addresses[0]!;
    setSavedId(preferred.id);
    applyRef.current(preferred);
  }, [enabled, book.loadedOnce, book.loading, book.loadFailed, book.addresses, savedId]);

  const pick = (id: string) => {
    setSavedId(id);
    const address = book.addresses.find((a) => a.id === id);
    if (address) applyRef.current(address);
  };
  const detach = () => setSavedId("");

  /**
   * The order body's fields for the address book. `signedIn` is passed by a customer whose number was confirmed a moment
   * ago (#588), before this hook has seen them signed in.
   */
  const bodyFields = (signedIn = enabled) =>
    signedIn && savedId
      ? { customer_address_id: savedId }
      : signedIn && saveNew
        ? { save_address: true, ...(label.trim() ? { address_label: label.trim() } : {}) }
        : {};

  return { addresses: book.addresses, savedId, pick, detach, saveNew, setSaveNew, label, setLabel, bodyFields };
}
