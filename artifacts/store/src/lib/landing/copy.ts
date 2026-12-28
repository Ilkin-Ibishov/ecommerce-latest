export type LandingLocale = "az" | "ru";

const ruPlural = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return `${n} ${few}`;
  return `${n} ${many}`;
};

export interface LandingCopy {
  htmlLang: string;
  title: (brand: string) => string;
  description: string;
  tagline: string;
  badge: string;
  popular: string;
  stepsTitle: string;
  steps: (domain: string) => ReadonlyArray<{ title: string; text: string }>;
  mock: { shop: string; order: string };
  navPricing: string;
  navCta: string;
  navCtaClosed: string;
  closing: string;
  cta: string;
  ctaClosed: string;
  featuresTitle: string;
  features: (domain: string) => ReadonlyArray<{ title: string; text: string }>;
  pricingTitle: string;
  /** One line under the plans title: prices are quoted per shop, none is shown. */
  priceNote: string;
  trial: (days: number) => string;
  planNames: Record<string, string>;
  /** products 0 means unlimited. */
  limits: (p: { points: number; products: number; staff: number }) => string[];
  /** Who each plan suits, shown where the price used to be. */
  planFor: Record<string, string>;
  planTry: string;
  planQuote: string;
  /** Pre-filled WhatsApp text for the quote button. */
  quoteMessage: (brand: string, plan: string) => string;
  noCommission: string;
  faqTitle: string;
  faq: ReadonlyArray<{ q: string; a: string }>;
  startTitle: string;
  startOpen: string;
  startClosed: string;
  form: Record<string, string>;
  footer: string;
  footerTerms: string;
  footerPrivacy: string;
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
    navPricing: "Paketlər",
    navCta: "Başla",
    navCtaClosed: "Tezliklə",
    stepsTitle: "3 addımda start",
    steps: (d) => [
      { title: "Adı seçin", text: `Mağaza adınızı yazın, adiniz.${d} saytınız sizə ayrılır.` },
      { title: "Telefonu təsdiqləyin", text: "Nömrənizi WhatsApp kodu ilə təsdiqləyin, sonra panelə telefon və parolla girin." },
      { title: "Satışa başlayın", text: "Məhsulları əlavə edin, sifarişləri və stoku bir paneldən idarə edin." },
    ],
    mock: { shop: "İdarəetmə paneli", order: "Kassa ekranı" },
    closing: "Mağazanızı bu gün yaradın",
    cta: "Mağaza yarat",
    ctaClosed: "Qeydiyyat tezliklə",
    featuresTitle: "Nə əldə edirsiniz",
    features: (d) => [
      { title: "Hazır onlayn mağaza", text: "Azərbaycan, rus və ingilis dilində vitrin, səbət, sifariş izləmə və kupon." },
      { title: "Kassa və anbar", text: "Kassada və saytda satış eyni stok jurnalında qeyd olunur, qalıq həmişə düzgündür." },
      { title: "WhatsApp ilə təsdiq", text: "Müştəri sifarişi WhatsApp kodu ilə təsdiqləyir, istəsə parolla da daxil olur və sifariş bildirişi alır." },
      { title: "Çatdırılma və qapıda ödəniş", text: "Çatdırılma haqqı təsdiq zamanı yazılır, ödəniş qapıda nağd edilə bilər." },
      { title: "Öz saytınız", text: `adiniz.${d} linki dərhal verilir, Pro paketində öz domeninizi də qoşa bilərsiniz.` },
      { title: "Telefonda idarəetmə", text: "Məhsul, sifariş və hesabatlar telefondan rahat idarə olunur." },
    ],
    pricingTitle: "Paketlər",
    priceNote: "Qiymət mağazanızın ölçüsünə görə fərdi hesablanır. Gizli ödəniş yoxdur.",
    trial: (d) => `${d} gün pulsuz sınaq`,
    planNames: { start: "Start", business: "Biznes", pro: "Pro" },
    limits: (p) => [`${p.points} satış nöqtəsi`, p.products ? `${p.products} məhsula qədər` : "Limitsiz məhsul", `${p.staff} işçi hesabı`],
    planFor: { start: "Yeni açılan kiçik mağaza üçün", business: "Böyüyən mağaza üçün", pro: "Böyük kataloq və komanda üçün" },
    planTry: "Pulsuz sına",
    planQuote: "Qiymət təklifi al",
    quoteMessage: (brand, plan) => `Salam! ${brand} ${plan} paketinin qiymətini öyrənmək istəyirəm.`,
    noCommission: "Satışlardan komissiya tutulmur",
    faqTitle: "Tez-tez verilən suallar",
    faq: [
      { q: "Mağaza nə qədər tez açılır?", a: "Qeydiyyatdan dərhal sonra saytınızın adı sizin üçün ayrılır." },
      { q: "Saytda onlayn kart ödənişi var?", a: "Hələ yoxdur. Sayt sifarişlərində qapıda nağd (və ya kuryer terminalı) və bank köçürməsi dəstəklənir; mağazada kassa satışında kart ödənişi qeyd olunur." },
      { q: "Öz domenimi qoşa bilərəm?", a: "Bəli, Pro paketində öz domeninizi qoşa bilərsiniz. Mağazanın Satio linki də işləməyə davam edir." },
      { q: "Məlumatlarım təhlükəsizdir?", a: "Hər mağazanın məlumatı ayrıdır və yalnız mağaza sahibinə görünür." },
    ],
    startTitle: "Mağazanızı yaradın",
    startOpen: "Mağaza adını və sayt linkini seçin, telefonunuzu WhatsApp kodu ilə təsdiqləyin.",
    startClosed: "Qeydiyyat bu günlərdə açılır. Bir az sonra yenidən baxın.",
    form: {
      name: "Mağaza adı", slug: "Sayt linki", phone: "WhatsApp nömrəsi", code: "Təsdiq kodu",
      sendCode: "Kodu göndər", create: "Mağazanı yarat", codeSent: "Kod WhatsApp-a göndərildi.", resend: "Kodu yenidən göndər",
      ok: "Hazırdır! Mağaza ünvanınız rezerv olundu:", okNote: "İdarəetmə paneli tezliklə açılacaq, sizinlə əlaqə saxlayacağıq.",
      okActive: "Mağazanız hazırdır!", okActiveNote: "Panelə ilk dəfə WhatsApp kodu ilə daxil olub parol təyin edin:",
      nameRequired: "Mağaza adını yazın.", nameShort: "Mağaza adı ən azı 2 simvol olmalıdır.",
      slugRequired: "Sayt linkini yazın.", invalid: "Sayt linki düzgün deyil (3-30 simvol: a-z, 0-9, tire).",
      reserved: "Bu link ayrılıb, başqasını seçin.", taken: "Bu link artıq tutulub.",
      phone_used: "Bu nömrə ilə artıq qeydiyyat var.", phoneRequired: "WhatsApp nömrəsini yazın.", badPhone: "Nömrə +994XXXXXXXXX formatında olmalıdır.",
      codeRequired: "Təsdiq kodunu yazın.",
      consentA: "Mən", termsLink: "Xidmət şərtləri", consentAnd: "və", privacyLink: "Məxfilik siyasəti", consentB: " ilə tanış oldum və razıyam.",
      terms_required: "Davam etmək üçün şərtlərlə razılaşın.", badCode: "Kod səhvdir və ya vaxtı bitib.", wait: "Çox tez-tez cəhd edilib, bir az gözləyin.", error: "Xəta oldu, bir az sonra yenidən cəhd edin.",
    },
    footer: "Bütün hüquqlar qorunur.",
    footerTerms: "Xidmət şərtləri",
    footerPrivacy: "Məxfilik siyasəti",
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
    navPricing: "Тарифы",
    navCta: "Начать",
    navCtaClosed: "Скоро",
    stepsTitle: "Старт за 3 шага",
    steps: (d) => [
      { title: "Выберите название", text: `Введите название магазина, сайт вашеимя.${d} закрепится за вами.` },
      { title: "Подтвердите телефон", text: "Подтвердите номер кодом из WhatsApp, затем входите в панель по телефону и паролю." },
      { title: "Начните продавать", text: "Добавьте товары, ведите заказы и склад из одной панели." },
    ],
    mock: { shop: "Панель управления", order: "Экран кассы" },
    closing: "Создайте магазин сегодня",
    cta: "Создать магазин",
    ctaClosed: "Регистрация скоро",
    featuresTitle: "Что вы получаете",
    features: (d) => [
      { title: "Готовый интернет-магазин", text: "Витрина, корзина, отслеживание заказов и купоны на азербайджанском, русском и английском." },
      { title: "Касса и склад", text: "Продажи на кассе и на сайте попадают в один журнал склада, остатки всегда верны." },
      { title: "Подтверждение через WhatsApp", text: "Клиент подтверждает заказ кодом из WhatsApp, при желании входит и по паролю, и получает уведомления о заказе." },
      { title: "Доставка и оплата при получении", text: "Стоимость доставки указывается при подтверждении, оплата наличными при получении." },
      { title: "Свой сайт", text: `Ссылка вашеимя.${d} выдаётся сразу, на тарифе Pro можно подключить и свой домен.` },
      { title: "Управление с телефона", text: "Товары, заказы и отчёты удобно вести с телефона." },
    ],
    pricingTitle: "Тарифы",
    priceNote: "Цена рассчитывается индивидуально под размер вашего магазина. Без скрытых платежей.",
    trial: (d) => `${ruPlural(d, "день", "дня", "дней")} бесплатно`,
    planNames: { start: "Старт", business: "Бизнес", pro: "Про" },
    limits: (p) => [
      ruPlural(p.points, "точка продаж", "точки продаж", "точек продаж"),
      p.products ? `до ${p.products} товаров` : "Без лимита товаров",
      ruPlural(p.staff, "аккаунт сотрудника", "аккаунта сотрудников", "аккаунтов сотрудников"),
    ],
    planFor: { start: "Для небольшого нового магазина", business: "Для растущего магазина", pro: "Для большого каталога и команды" },
    planTry: "Попробовать бесплатно",
    planQuote: "Узнать цену",
    quoteMessage: (brand, plan) => `Здравствуйте! Хочу узнать цену тарифа ${brand} «${plan}».`,
    noCommission: "Без комиссии с продаж",
    faqTitle: "Частые вопросы",
    faq: [
      { q: "Как быстро откроется магазин?", a: "Сразу после регистрации название сайта закрепляется за вами." },
      { q: "Есть онлайн-оплата картой на сайте?", a: "Пока нет. Для заказов с сайта поддерживаются наличные при получении (или терминал курьера) и банковский перевод; на кассе в магазине можно отметить оплату картой." },
      { q: "Можно подключить свой домен?", a: "Да, на тарифе Pro можно подключить свой домен. Ссылка магазина на Satio при этом продолжает работать." },
      { q: "Мои данные в безопасности?", a: "Данные каждого магазина отделены и видны только владельцу." },
    ],
    startTitle: "Создайте свой магазин",
    startOpen: "Выберите название и ссылку магазина, подтвердите телефон кодом из WhatsApp.",
    startClosed: "Регистрация откроется в ближайшие дни. Загляните позже.",
    form: {
      name: "Название магазина", slug: "Адрес сайта", phone: "Номер WhatsApp", code: "Код подтверждения",
      sendCode: "Отправить код", create: "Создать магазин", codeSent: "Код отправлен в WhatsApp.", resend: "Отправить код ещё раз",
      ok: "Готово! Адрес вашего магазина зарезервирован:", okNote: "Панель управления скоро откроется, мы свяжемся с вами.",
      okActive: "Ваш магазин готов!", okActiveNote: "Впервые войдите в панель по коду из WhatsApp и задайте пароль:",
      nameRequired: "Введите название магазина.", nameShort: "Название магазина — минимум 2 символа.",
      slugRequired: "Введите адрес сайта.", invalid: "Адрес сайта неверен (3-30 символов: a-z, 0-9, дефис).",
      reserved: "Этот адрес занят системой, выберите другой.", taken: "Этот адрес уже занят.",
      phone_used: "С этим номером уже есть регистрация.", phoneRequired: "Введите номер WhatsApp.", badPhone: "Номер в формате +994XXXXXXXXX.",
      codeRequired: "Введите код подтверждения.",
      consentA: "Я ознакомился и согласен с", termsLink: "Условиями использования", consentAnd: "и", privacyLink: "Политикой конфиденциальности", consentB: ".",
      terms_required: "Чтобы продолжить, согласитесь с условиями.", badCode: "Код неверен или истёк.", wait: "Слишком много попыток, подождите немного.", error: "Ошибка, попробуйте позже.",
    },
    footer: "Все права защищены.",
    footerTerms: "Условия использования",
    footerPrivacy: "Политика конфиденциальности",
    otherLang: "Azərbaycanca",
  },
};
