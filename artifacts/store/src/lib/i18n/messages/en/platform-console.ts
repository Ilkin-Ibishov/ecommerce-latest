import type { MessageSchema } from "../schema";

/** Platform console shell and store list, board 44 "Platforma idarəsi" (design D). */
const part = {
  PlatformConsole: {
    nav: {
      label: "Platform menu",
      brandSuffix: "platform",
      stores: "Stores",
      planPayments: "Payments",
      plans: "Plans",
      billing: "Invoices",
      analytics: "Analytics",
      ownerOnly: "Only the platform owner sees this. Shop owners have their own panel.",
      signOut: "Sign out",
    },
    stores: {
      title: "Stores",
      summary: "{count} stores in all",
      waiting: "{count} payments to check",
      create: "+ Create store",
      filters: "Filter by state",
      colStore: "Store",
      colPlan: "Plan",
      colState: "State",
      colOrders: "Orders",
      colRevenue: "Revenue",
      noPlan: "Unpaid",
      empty: "No stores match this filter.",
      loading: "Loading…",
      loadFailed: "The list could not be loaded. Reload the page, or sign in again.",
    },
    state: {
      trialing: "Trial",
      active: "Active",
      past_due: "Payment late",
      cancelled: "Cancelled",
      suspended: "Paused",
      disabled: "Closed",
    },
    panel: {
      pick: "Pick a store to open it here.",
      owner: "owner {owner}",
      since: "registered {date}",
      factPlan: "Plan",
      factState: "State",
      factOrders: "Orders",
      factRevenue: "Revenue",
      loadFailed: "The store could not be opened. Pick it again.",
      actions: "Actions",
      suspend: "Pause the shop window",
      reactivate: "Open the shop window",
      openDetail: "Details",
      actionFailed: "That did not work. Try again in a moment.",
      auditNote: "Status changes and payment confirmations go to the platform audit log.",
    },
    payment: {
      title: "Confirm payment",
      claimed: "The owner says \"I paid\": {plan} · {interval} · {amount}. Check the transfer on the bank statement.",
      open: "A plan is chosen, no \"I paid\" yet: {plan} · {interval} · {amount}.",
      confirm: "Confirm · start the plan",
      notFound: "Not found",
    },
  },
} satisfies Partial<MessageSchema>;

export default part;
