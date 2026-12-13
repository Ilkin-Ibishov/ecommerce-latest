import type { MessageSchema } from "../../schema";

// S4: units with the courier (CourierUnitsPage).
const part = {
  CourierUnits: {
    title: "Courier units",
    subtitle: "Units a courier still holds after a cancel or a refusal, and what couriers owe.",
    empty: "No units are with a courier.",
    columnOrder: "Order",
    columnCustomer: "Customer",
    columnItem: "Item",
    columnOutstanding: "With courier",
    columnOwed: "Owed",
    columnActions: "Actions",
    quantityLabel: "Units",
    receive: "Receive",
    notReturned: "Not returned",
    waive: "Waive",
    waiveNoteLabel: "Why is it waived?",
    waiveNotePlaceholder: "For example: the courier paid",
    save: "Save",
    cancel: "Cancel",
    loadFailed: "Failed to load courier units.",
    actionFailed: "The step failed.",
    owedValue: "{amount} AZN",
    err_courier_units_exceeded: "That is more than the courier holds.",
    err_waive_note_required: "Write why it is waived.",
    err_nothing_to_waive: "Nothing is owed on this line.",
    err_owner_only: "Only the owner can do this.",
    err_invalid_input: "Enter a whole number of at least 1.",
  },
} satisfies Partial<MessageSchema["Admin"]>;

export default part;
