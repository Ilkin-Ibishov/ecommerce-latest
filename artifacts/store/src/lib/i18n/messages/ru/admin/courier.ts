import type { MessageSchema } from "../../schema";

// S4: units with the courier (CourierUnitsPage).
const part = {
  CourierUnits: {
    title: "Товары у курьера",
    subtitle: "Товары, оставшиеся у курьера после отмены или отказа, и долги курьеров.",
    empty: "У курьеров нет товаров.",
    columnOrder: "Заказ",
    columnCustomer: "Клиент",
    columnItem: "Товар",
    columnOutstanding: "У курьера",
    columnOwed: "Долг",
    columnActions: "Действия",
    quantityLabel: "Кол-во",
    receive: "Принять",
    notReturned: "Не возвращено",
    waive: "Списать долг",
    waiveNoteLabel: "Почему долг списан?",
    waiveNotePlaceholder: "Например: курьер оплатил",
    save: "Сохранить",
    cancel: "Отмена",
    loadFailed: "Не удалось загрузить товары у курьера.",
    actionFailed: "Действие не выполнено.",
    owedValue: "{amount} AZN",
    err_courier_units_exceeded: "Это больше, чем есть у курьера.",
    err_waive_note_required: "Напишите, почему долг списан.",
    err_nothing_to_waive: "По этой строке нет долга.",
    err_owner_only: "Это может сделать только владелец.",
    err_invalid_input: "Введите целое число не меньше 1.",
  },
} satisfies Partial<MessageSchema["Admin"]>;

export default part;
