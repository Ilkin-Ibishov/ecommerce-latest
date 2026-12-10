/**
 * Features that exist in the UI but are off until a store really offers them.
 * See docs/business-rules.md §2 (installment text) and #250 (move this to a store setting).
 */

/** "Pay X AZN per month" text. Off: no store has a real installment partner yet. */
export const INSTALLMENTS_ENABLED = false;

/** Months used for the installment text when it is enabled. */
export const INSTALLMENT_MONTHS = 12;
