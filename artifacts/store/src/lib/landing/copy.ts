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
  mock: { shop: string; order: string };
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
  /** products 0 means unlimited. */
  limits: (p: { points: number; products: number; staff: number }) => string[];
  yearly: (amount: number, currency: string) => string;
  noCommission: string;
  faqTitle: string;
  faq: ReadonlyArray<{ q: string; a: string }>;
  startTitle: string;
  startOpen: string;
  startClosed: string;
  form: Record<string, string>;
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
    mock: { shop: "İdarəetmə paneli", order: "Kassa ekranı" },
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
    limits: (p) => [`${p.points} satış nöqtəsi`, p.products ? `${p.products} məhsula qədər` : "Limitsiz məhsul", `${p.staff} işçi hesabı`],
    yearly: (a, cur) => `İllik ödənişdə ${a} ${cur} (2 ay pulsuz)`,
    noCommission: "Satışlardan komissiya tutulmur",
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
    form: {
      name: "Mağaza adı", slug: "Sayt linki", phone: "WhatsApp nömrəsi", code: "Təsdiq kodu",
      sendCode: "Kodu göndər", create: "Mağazanı yarat", codeSent: "Kod WhatsApp-a göndərildi.", resend: "Kodu yenidən göndər",
      ok: "Hazırdır! Mağaza ünvanınız rezerv olundu:", okNote: "İdarəetmə paneli tezliklə açılacaq, sizinlə əlaqə saxlayacağıq.",
      okActive: "Mağazanız hazırdır!", okActiveNote: "Panelə WhatsApp-a gələn kodla daxil olun:",
      invalid: "Ad və ya link düzgün deyil (3-30 simvol: a-z, 0-9, tire).", reserved: "Bu link ayrılıb, başqasını seçin.",
      taken: "Bu link artıq tutulub.", phone_used: "Bu nömrə ilə artıq qeydiyyat var.", badPhone: "Nömrə +994XXXXXXXXX formatında olmalıdır.",
      consentA: "Mən", termsLink: "Xidmət şərtləri", consentAnd: "və", privacyLink: "Məxfilik siyasəti", consentB: " ilə tanış oldum və razıyam.",
      terms_required: "Davam etmək üçün şərtlərlə razılaşın.", badCode: "Kod səhvdir və ya vaxtı bitib.", wait: "Çox tez-tez cəhd edilib, bir az gözləyin.", error: "Xəta oldu, bir az sonra yenidən cəhd edin.",
    },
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
    mock: { shop: "Панель управления", order: "Экран кассы" },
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
    limits: (p) => [`${p.points} точек продаж`, p.products ? `до ${p.products} товаров` : "Без лимита товаров", `${p.staff} аккаунтов сотрудников`],
    yearly: (a, cur) => `При оплате за год ${a} ${cur} (2 месяца бесплатно)`,
    noCommission: "Без комиссии с продаж",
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
    form: {
      name: "Название магазина", slug: "Адрес сайта", phone: "Номер WhatsApp", code: "Код подтверждения",
      sendCode: "Отправить код", create: "Создать магазин", codeSent: "Код отправлен в WhatsApp.", resend: "Отправить код ещё раз",
      ok: "Готово! Адрес вашего магазина зарезервирован:", okNote: "Панель управления скоро откроется, мы свяжемся с вами.",
      okActive: "Ваш магазин готов!", okActiveNote: "Войдите в панель по коду из WhatsApp:",
      invalid: "Название или адрес неверны (3-30 символов: a-z, 0-9, дефис).", reserved: "Этот адрес занят системой, выберите другой.",
      taken: "Этот адрес уже занят.", phone_used: "С этим номером уже есть регистрация.", badPhone: "Номер в формате +994XXXXXXXXX.",
      consentA: "Я ознакомился и согласен с", termsLink: "Условиями использования", consentAnd: "и", privacyLink: "Политикой конфиденциальности", consentB: ".",
      terms_required: "Чтобы продолжить, согласитесь с условиями.", badCode: "Код неверен или истёк.", wait: "Слишком много попыток, подождите немного.", error: "Ошибка, попробуйте позже.",
    },
    footer: "Все права защищены.",
    otherLang: "Azərbaycanca",
  },
};
