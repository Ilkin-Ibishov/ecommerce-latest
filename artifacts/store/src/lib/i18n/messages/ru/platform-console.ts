import type { MessageSchema } from "../schema";

/** Platform console shell and store list, board 44 "Platforma idarəsi" (design D). */
const part = {
  PlatformConsole: {
    nav: {
      label: "Меню платформы",
      brandSuffix: "платформа",
      stores: "Магазины",
      planPayments: "Платежи",
      plans: "Тарифы",
      billing: "Счета",
      analytics: "Статистика",
      ownerOnly: "Видно только владельцу платформы. У владельцев магазинов своя панель.",
      signOut: "Выйти",
    },
    stores: {
      title: "Магазины",
      summary: "Всего магазинов: {count}",
      waiting: "Платежей на проверке: {count}",
      create: "+ Создать магазин",
      filters: "Фильтр по состоянию",
      colStore: "Магазин",
      colPlan: "Тариф",
      colState: "Состояние",
      colOrders: "Заказы",
      colRevenue: "Выручка",
      noPlan: "Не оплачен",
      empty: "Нет магазинов под этот фильтр.",
      loading: "Загрузка…",
      loadFailed: "Список не загрузился. Обновите страницу или войдите снова.",
    },
    state: {
      trialing: "Пробный",
      active: "Активен",
      past_due: "Оплата просрочена",
      cancelled: "Отменён",
      suspended: "Остановлен",
      disabled: "Закрыт",
    },
    panel: {
      pick: "Выберите магазин, чтобы открыть его здесь.",
      owner: "владелец {owner}",
      since: "регистрация {date}",
      factPlan: "Тариф",
      factState: "Состояние",
      factOrders: "Заказы",
      factRevenue: "Выручка",
      loadFailed: "Магазин не открылся. Выберите его снова.",
      actions: "Действия",
      suspend: "Остановить витрину",
      reactivate: "Открыть витрину",
      openDetail: "Подробнее",
      actionFailed: "Не получилось. Попробуйте чуть позже.",
      auditNote: "Смена состояния и подтверждение оплаты записываются в журнал платформы.",
    },
    payment: {
      title: "Подтвердить оплату",
      claimed: "Владелец нажал «Я оплатил»: {plan} · {interval} · {amount}. Проверьте назначение платежа в выписке банка.",
      open: "Тариф выбран, «Я оплатил» ещё нет: {plan} · {interval} · {amount}.",
      confirm: "Подтвердить · включить тариф",
      notFound: "Не найдено",
    },
  },
} satisfies Partial<MessageSchema>;

export default part;
