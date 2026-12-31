import type { KeyboardEvent } from "react";

/**
 * For a search box inside a form (the phone order form): Enter only searches, it never sends the form around it.
 * The box already searches while the person types.
 */
export function keepEnterInBox(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key === "Enter") e.preventDefault();
}
