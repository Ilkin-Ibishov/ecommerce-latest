import type { MessageSchema } from "../schema";

// S10: city and delivery method at checkout, on the phone-order form and in the order edit.
const part = {
  Delivery: {
    cityLabel: "Город или район",
    cityPlaceholder: "Выберите",
    methodLegend: "Способ доставки",
    chooseCityFirst: "Выберите город, чтобы увидеть способы доставки.",
    noMethodForCity: "В этот город доставки нет. Выберите другой город или свяжитесь с магазином.",
    noMethods: "Сейчас магазин не доставляет, поэтому заказы не принимаются.",
    methodRequired: "Выберите способ доставки.",
    cityRequired: "Выберите город.",
    chooseMethod: "Выберите способ",
    free: "Бесплатно",
    freeRemaining: "бесплатно ещё от {amount} AZN",
    eta: "{min}-{max} дн.",
    etaOne: "{days} дн.",
    pickup: "Самовывоз",
    loadFailed: "Не удалось загрузить способы доставки.",
    methodUnavailable: "Выбранный способ доставки больше недоступен. Выберите снова.",
    // #500: address details.
    detailsToggle: "Дом, подъезд, этаж, квартира",
    detailsHint: "Необязательно. Курьер найдёт вас без звонка.",
    detailBuilding: "Дом",
    detailEntrance: "Подъезд",
    detailFloor: "Этаж",
    detailApartment: "Квартира",
    detailLandmark: "Ориентир",
    landmarkPlaceholder: "Напр. рядом с аптекой",
  },
} satisfies Partial<MessageSchema>;

export default part;
