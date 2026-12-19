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
    // #500: address details.
    detailsToggle: "Building, entrance, floor, apartment",
    detailsHint: "Optional. Helps the courier find you without calling.",
    detailBuilding: "Building",
    detailEntrance: "Entrance",
    detailFloor: "Floor",
    detailApartment: "Apartment",
    detailLandmark: "Landmark",
    landmarkPlaceholder: "E.g. next to the pharmacy",
  },
  // #501: the customer's address book.
  AddressBook: {
    title: "My addresses",
    savedTitle: "Saved addresses",
    newAddress: "New address",
    saveThis: "Save this address",
    labelLabel: "Name (e.g. Home, Work)",
    labelPlaceholder: "Home",
    cityLabel: "City",
    cityNone: "Not chosen",
    lineLabel: "Address",
    defaultBadge: "Default",
    makeDefault: "Make default",
    edit: "Edit",
    delete: "Delete",
    deleteConfirm: "Delete this address? Past orders do not change.",
    add: "Add address",
    save: "Save",
    cancel: "Cancel",
    empty: "No saved addresses yet. Your address appears here after your first order.",
    limit: "You can keep up to 10 addresses. Delete one to add another.",
    saveFailed: "The address could not be saved.",
    loadFailed: "The addresses could not be loaded.",
  },
} satisfies Partial<MessageSchema>;

export default part;
