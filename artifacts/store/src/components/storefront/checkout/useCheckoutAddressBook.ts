import { useEffect, useRef, useState } from "react";
import { useAddressBook, type SavedAddress } from "@/lib/hooks/useAddressBook";

/**
 * #501 (spec FR-20): saved addresses at checkout. The default one is picked once the list loads, so a returning
 * customer checks out without typing; picking a card fills the city, the address and the details through `apply`.
 * Typing over a picked address turns it into a new one (`detach`), which "Save this address" (on by default) keeps.
 */
export function useCheckoutAddressBook(enabled: boolean, apply: (address: SavedAddress) => void) {
  const book = useAddressBook(enabled);
  const [savedId, setSavedId] = useState("");
  const [saveNew, setSaveNew] = useState(true);
  const [label, setLabel] = useState("");
  const pickedDefault = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (pickedDefault.current || book.addresses.length === 0) return;
    pickedDefault.current = true;
    const preferred = book.addresses.find((a) => a.is_default) ?? book.addresses[0]!;
    setSavedId(preferred.id);
    applyRef.current(preferred);
  }, [book.addresses]);

  const pick = (id: string) => {
    setSavedId(id);
    const address = book.addresses.find((a) => a.id === id);
    if (address) applyRef.current(address);
  };
  const detach = () => setSavedId("");

  /** The order body's fields for the address book. */
  const bodyFields = () =>
    savedId
      ? { customer_address_id: savedId }
      : enabled && saveNew
        ? { save_address: true, ...(label.trim() ? { address_label: label.trim() } : {}) }
        : {};

  return { addresses: book.addresses, savedId, pick, detach, saveNew, setSaveNew, label, setLabel, bodyFields };
}
