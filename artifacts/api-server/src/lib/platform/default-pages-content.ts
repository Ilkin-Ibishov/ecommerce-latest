/**
 * DRAFT texts for the pages every new store starts with (delivery, returns, terms, privacy).
 * They are generic starting points, NOT legal advice: a lawyer must review them before paid plans launch,
 * and each owner can edit them in the admin CMS. Content is HTML (sanitized again on every admin save).
 * Locales match page_translations_locale_check: az, ru, en.
 */
export type PageLocale = "az" | "ru" | "en";
export type DefaultPageSlug = "delivery" | "returns" | "terms" | "privacy";

interface Text { title: string; html: string }

export const DEFAULT_PAGES: Record<DefaultPageSlug, Record<PageLocale, Text>> = {
  delivery: {
    az: { title: "Çatdırılma", html: "<p>Sifarişlər təsdiqləndikdən sonra çatdırılır. Çatdırılma müddəti və qiyməti ünvandan asılıdır və sifariş zamanı göstərilir.</p><ul><li>Sifarişin statusu barədə sizə məlumat verilir.</li><li>Çatdırılma zamanı məhsulu yoxlaya bilərsiniz.</li><li>Sualınız olarsa, saytdakı əlaqə nömrəsi ilə bizə yazın.</li></ul>" },
    ru: { title: "Доставка", html: "<p>Заказы доставляются после подтверждения. Срок и стоимость доставки зависят от адреса и показываются при оформлении заказа.</p><ul><li>Мы сообщаем вам о статусе заказа.</li><li>При получении вы можете проверить товар.</li><li>По любым вопросам пишите на контактный номер, указанный на сайте.</li></ul>" },
    en: { title: "Delivery", html: "<p>Orders are delivered after confirmation. Delivery time and cost depend on your address and are shown at checkout.</p><ul><li>We keep you informed about your order status.</li><li>You can check the goods when they arrive.</li><li>For any question, contact us on the number shown on this site.</li></ul>" },
  },
  returns: {
    az: { title: "Qaytarma və dəyişdirmə", html: "<p>Məhsulda qüsur və ya uyğunsuzluq varsa, çatdırılmadan sonra mümkün qədər tez bizimlə əlaqə saxlayın.</p><ul><li>Məhsul istifadə olunmamış və qablaşdırılmış vəziyyətdə olmalıdır.</li><li>Qüsurlu məhsul dəyişdirilir və ya pulu qaytarılır.</li><li>Qaytarma şərtləri məhsulun növündən asılı ola bilər.</li></ul>" },
    ru: { title: "Возврат и обмен", html: "<p>Если в товаре есть дефект или он не подошёл, свяжитесь с нами как можно скорее после получения.</p><ul><li>Товар должен быть неиспользованным и в упаковке.</li><li>Бракованный товар заменяется или деньги возвращаются.</li><li>Условия возврата могут зависеть от вида товара.</li></ul>" },
    en: { title: "Returns and exchanges", html: "<p>If an item is faulty or not as described, contact us as soon as possible after delivery.</p><ul><li>The item must be unused and in its packaging.</li><li>A faulty item is replaced or refunded.</li><li>Return terms may depend on the type of product.</li></ul>" },
  },
  terms: {
    az: { title: "İstifadə şərtləri", html: "<p>Bu saytdan sifariş verməklə aşağıdakı şərtləri qəbul edirsiniz.</p><h2>Sifariş və qiymət</h2><p>Sifariş təsdiqləndikdən sonra qüvvəyə minir. Qiymətlər AZN ilə göstərilir və dəyişə bilər.</p><h2>Ödəniş və çatdırılma</h2><p>Ödəniş üsulları və çatdırılma şərtləri sifariş səhifəsində göstərilir.</p><h2>Məsuliyyət</h2><p>Məhsul haqqında məlumat dəqiq olmağa çalışılır, lakin səhvlər ola bilər. Belə hallarda sizinlə əlaqə saxlanılır.</p>" },
    ru: { title: "Условия использования", html: "<p>Оформляя заказ на этом сайте, вы принимаете следующие условия.</p><h2>Заказ и цена</h2><p>Заказ вступает в силу после подтверждения. Цены указаны в AZN и могут изменяться.</p><h2>Оплата и доставка</h2><p>Способы оплаты и условия доставки показываются при оформлении заказа.</p><h2>Ответственность</h2><p>Мы стараемся указывать точную информацию о товарах, но возможны ошибки. В таких случаях мы свяжемся с вами.</p>" },
    en: { title: "Terms of use", html: "<p>By placing an order on this site you accept the following terms.</p><h2>Orders and prices</h2><p>An order takes effect once it is confirmed. Prices are in AZN and may change.</p><h2>Payment and delivery</h2><p>Payment methods and delivery terms are shown at checkout.</p><h2>Liability</h2><p>We try to keep product information accurate, but mistakes can happen. In that case we will contact you.</p>" },
  },
  privacy: {
    az: { title: "Məxfilik siyasəti", html: "<p>Sifariş zamanı verdiyiniz şəxsi məlumatlar (ad, telefon nömrəsi, ünvan) yalnız sifarişi qəbul etmək, çatdırmaq və sizinlə əlaqə saxlamaq üçün istifadə olunur.</p><ul><li>Məlumatlarınız üçüncü şəxslərə satılmır.</li><li>Çatdırılma və bildiriş (məsələn WhatsApp) xidmətləri məlumatı yalnız sifarişin icrası üçün alır.</li><li>Məlumatlarınızın silinməsini və ya düzəldilməsini istəmək üçün mağaza ilə əlaqə saxlayın.</li></ul>" },
    ru: { title: "Политика конфиденциальности", html: "<p>Личные данные, которые вы указываете при заказе (имя, номер телефона, адрес), используются только для приёма и доставки заказа и связи с вами.</p><ul><li>Ваши данные не продаются третьим лицам.</li><li>Службы доставки и уведомлений (например WhatsApp) получают данные только для выполнения заказа.</li><li>Чтобы удалить или исправить свои данные, свяжитесь с магазином.</li></ul>" },
    en: { title: "Privacy policy", html: "<p>The personal data you give when ordering (name, phone number, address) is used only to take and deliver your order and to contact you.</p><ul><li>Your data is not sold to third parties.</li><li>Delivery and messaging services (for example WhatsApp) receive it only to fulfil the order.</li><li>To have your data corrected or deleted, contact the store.</li></ul>" },
  },
};

export const DEFAULT_PAGE_SLUGS = Object.keys(DEFAULT_PAGES) as DefaultPageSlug[];
