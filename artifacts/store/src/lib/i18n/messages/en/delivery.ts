import type { MessageSchema } from "../schema";

// S10: city and delivery method at checkout, on the phone-order form and in the order edit.
const part = {
  Delivery: {
    cityLabel: "City or district",
    cityPlaceholder: "Choose",
    methodLegend: "Delivery method",
    chooseCityFirst: "Choose a city to see the delivery methods.",
    noMethodForCity: "There is no delivery to this city. Choose another city or contact the store.",
    noMethods: "The store has no delivery right now, so it takes no orders.",
    methodRequired: "Choose a delivery method.",
    cityRequired: "Choose a city.",
    chooseMethod: "Choose a method",
    free: "Free",
    freeRemaining: "free with {amount} AZN more",
    eta: "{min}-{max} days",
    etaOne: "{days} days",
    pickup: "Pick up at the store",
    loadFailed: "The delivery methods failed to load.",
    methodUnavailable: "The delivery method you chose is no longer available. Choose again.",
  },
} satisfies Partial<MessageSchema>;

export default part;
