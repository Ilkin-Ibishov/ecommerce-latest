export type LandingLocale = "az" | "ru";

export interface LandingCopy {
  htmlLang: string;
  title: (brand: string) => string;
  description: string;
  tagline: string;
  badge: string;
  popular: string;
  stepsTitle: string;
  steps: ReadonlyArray<{ title: string; text: string }>;
  mock: { shop: string; items: ReadonlyArray<string>; add: string; order: string };
  navPricing: string;
  navCta: string;
  navCtaClosed: string;
  closing: string;
  cta: string;
  ctaClosed: string;
  featuresTitle: string;
  features: ReadonlyArray<{ title: string; text: string }>;
  pricingTitle: string;
  perMonth: string;
  trial: (days: number) => string;
  planNames: Record<string, string>;
  limits: (p: { points: number; products: number; staff: number }) => string[];
  faqTitle: string;
  faq: ReadonlyArray<{ q: string; a: string }>;
  startTitle: string;
  startOpen: string;
  startClosed: string;
  footer: string;
  otherLang: string;
}

export const COPY: Record<LandingLocale, LandingCopy> = {
  az: {
    htmlLang: "az",
    title: (b) => `${b} — onlayn mağaza və kassa bir yerdə`,
    description:
      "Öz onlayn mağazanızı dəqiqələr içində yaradın: anbar, kassa, sifarişlər və WhatsApp bildirişləri bir sistemdə.",
    tagline: "Onlayn mağaza, kassa və anbar — bir yerdə. Öz brendinizlə.",
    badge: "Azərbaycan mağazaları üçün",
    popular: "Ən çox seçilən",
    navPricing: "Qiymətlər",
    navCta: "Başla",
    navCtaClosed: "Tezliklə",
    stepsTitle: "3 addımda start",
    steps: [
      { title: "Adı seçin", text: "Mağaza adınızı yazın, adiniz.platforma saytınız sizə ayrılır." },
      { title: "Telefonu təsdiqləyin", text: "WhatsApp-a gələn kodla girin, şifrə lazım deyil." },
      { title: "Satışa başlayın", text: "Məhsulları əlavə edin, sifarişləri və stoku bir paneldən idarə edin." },
    ],
    mock: { shop: "Sizin mağaza", items: ["Krossovka", "Çanta", "Saat", "Kofta"], add: "Səbətə at", order: "Yeni sifariş" },
    closing: "Mağazanızı bu gün yaradın",
    cta: "Mağaza yarat",
    ctaClosed: "Qeydiyyat tezliklə",
    featuresTitle: "Nə əldə edirsiniz",
    features: [
      { title: "Hazır onlayn mağaza", text: "Azərbaycan, rus və ingilis dilində vitrin, səbət, sifariş izləmə və kupon." },
      { title: "Kassa və anbar", text: "Kassada və saytda satış eyni stok jurnalında qeyd olunur, qalıq həmişə düzgündür." },
      { title: "WhatsApp ilə giriş", text: "Müştərilər şifrəsiz, WhatsApp kodu ilə daxil olur və sifariş bildirişi alır." },
      { title: "Çatdırılma və qapıda ödəniş", text: "Çatdırılma haqqı təsdiq zamanı yazılır, ödəniş qapıda nağd edilə bilər." },
      { title: "Öz saytınız", text: "adiniz.platforma linki dərhal verilir, sonra öz domeninizi qoşa bilərsiniz." },
      { title: "Telefonda idarəetmə", text: "Məhsul, sifariş və hesabatlar telefondan rahat idarə olunur." },
    ],
    pricingTitle: "Qiymətlər",
    perMonth: "ay",
    trial: (d) => `${d} gün pulsuz sınaq`,
    planNames: { start: "Start", business: "Biznes", pro: "Pro" },
    limits: (p) => [`${p.points} satış nöqtəsi`, `${p.products} məhsula qədər`, `${p.staff} işçi hesabı`],
    faqTitle: "Tez-tez verilən suallar",
    faq: [
      { q: "Mağaza nə qədər tez açılır?", a: "Qeydiyyatdan dərhal sonra saytınızın adı sizin üçün ayrılır." },
      { q: "Kart ilə ödəniş var?", a: "Hələ yoxdur. Qapıda nağd ödəniş və bank köçürməsi dəstəklənir." },
      { q: "Öz domenimi qoşa bilərəm?", a: "Bəli, sonrakı mərhələdə öz domeninizi qoşmaq mümkün olacaq." },
      { q: "Məlumatlarım təhlükəsizdir?", a: "Hər mağazanın məlumatı ayrıdır və yalnız mağaza sahibinə görünür." },
    ],
    startTitle: "Mağazanızı yaradın",
    startOpen: "Mağaza adını və sayt linkini seçin, telefonunuzu WhatsApp kodu ilə təsdiqləyin.",
    startClosed: "Qeydiyyat bu günlərdə açılır. Bir az sonra yenidən baxın.",
    footer: "Bütün hüquqlar qorunur.",
    otherLang: "Русский",
  },
  ru: {
    htmlLang: "ru",
    title: (b) => `${b} — интернет-магазин и касса в одном месте`,
    description:
      "Создайте свой интернет-магазин за минуты: склад, касса, заказы и уведомления в WhatsApp в одной системе.",
    tagline: "Интернет-магазин, касса и склад в одном месте. Под вашим брендом.",
    badge: "Для магазинов Азербайджана",
    popular: "Самый популярный",
    navPricing: "Цены",
    navCta: "Начать",
    navCtaClosed: "Скоро",
    stepsTitle: "Старт за 3 шага",
    steps: [
      { title: "Выберите название", text: "Введите название магазина, сайт вашеимя.платформа закрепится за вами." },
      { title: "Подтвердите телефон", text: "Войдите по коду из WhatsApp, пароль не нужен." },
      { title: "Начните продавать", text: "Добавьте товары, ведите заказы и склад из одной панели." },
    ],
    mock: { shop: "Ваш магазин", items: ["Кроссовки", "Сумка", "Часы", "Свитер"], add: "В корзину", order: "Новый заказ" },
    closing: "Создайте магазин сегодня",
    cta: "Создать магазин",
    ctaClosed: "Регистрация скоро",
    featuresTitle: "Что вы получаете",
    features: [
      { title: "Готовый интернет-магазин", text: "Витрина, корзина, отслеживание заказов и купоны на азербайджанском, русском и английском." },
      { title: "Касса и склад", text: "Продажи на кассе и на сайте попадают в один журнал склада, остатки всегда верны." },
      { title: "Вход через WhatsApp", text: "Клиенты входят по коду из WhatsApp без пароля и получают уведомления о заказе." },
      { title: "Доставка и оплата при получении", text: "Стоимость доставки указывается при подтверждении, оплата наличными при получении." },
      { title: "Свой сайт", text: "Ссылка вашеимя.платформа выдаётся сразу, позже можно подключить свой домен." },
      { title: "Управление с телефона", text: "Товары, заказы и отчёты удобно вести с телефона." },
    ],
    pricingTitle: "Цены",
    perMonth: "мес",
    trial: (d) => `${d} дней бесплатно`,
    planNames: { start: "Старт", business: "Бизнес", pro: "Про" },
    limits: (p) => [`${p.points} точек продаж`, `до ${p.products} товаров`, `${p.staff} аккаунтов сотрудников`],
    faqTitle: "Частые вопросы",
    faq: [
      { q: "Как быстро откроется магазин?", a: "Сразу после регистрации название сайта закрепляется за вами." },
      { q: "Есть оплата картой?", a: "Пока нет. Поддерживаются наличные при получении и банковский перевод." },
      { q: "Можно подключить свой домен?", a: "Да, на следующем этапе можно будет подключить свой домен." },
      { q: "Мои данные в безопасности?", a: "Данные каждого магазина отделены и видны только владельцу." },
    ],
    startTitle: "Создайте свой магазин",
    startOpen: "Выберите название и ссылку магазина, подтвердите телефон кодом из WhatsApp.",
    startClosed: "Регистрация откроется в ближайшие дни. Загляните позже.",
    footer: "Все права защищены.",
    otherLang: "Azərbaycanca",
  },
};
