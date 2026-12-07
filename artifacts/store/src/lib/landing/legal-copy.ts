import type { LandingLocale } from "./copy.ts";

/**
 * DRAFT platform Terms of Service and Privacy Policy (az, ru). Generic starting text, NOT legal advice:
 * a lawyer must review and approve it before paid plans start. The operator's legal name, tax id and
 * contact address are placeholders in square brackets and must be filled in by the owner.
 * When the substance changes, bump TERMS_VERSION in artifacts/api-server/src/lib/signup-rules.ts.
 */
export type LegalKind = "terms" | "privacy";
interface Section { h: string; p: string[] }
interface Doc { title: string; sections: Section[] }
interface Legal { draft: string; updated: string; back: string; docs: Record<LegalKind, Doc> }

const AZ_TERMS: Doc = {
  title: "Xidmət şərtləri",
  sections: [
    { h: "1. Xidmət", p: ["Platforma satıcılara onlayn mağaza, kassa, anbar uçotu və sifariş idarəetməsi təqdim edir. Xidməti [Operatorun hüquqi adı, VÖEN] göstərir."] },
    { h: "2. Hesab və məsuliyyət", p: ["Qeydiyyat zamanı verdiyiniz telefon nömrəsi və ad düzgün olmalıdır. Mağazanızdakı məhsul, qiymət, mətn və müştəri ilə münasibətlərə siz cavabdehsiniz."] },
    { h: "3. Pulsuz sınaq və ödəniş", p: ["Yeni mağazalara pulsuz sınaq müddəti verilir. Sınaqdan sonra seçdiyiniz tarif üzrə aylıq və ya illik ödəniş tətbiq olunur. Tariflər və limitlər saytda göstərilir və əvvəlcədən xəbərdarlıqla dəyişə bilər."] },
    { h: "4. Qadağan olunan istifadə", p: ["Qanunsuz məhsulların satışı, aldatma, xidmətin təhlükəsizliyinə zərər vurmaq və başqalarının məlumatlarından sui-istifadə qadağandır. Qaydaların pozulması mağazanın dayandırılmasına səbəb ola bilər."] },
    { h: "5. Məlumatlar və mağazanın silinməsi", p: ["Mağaza məlumatları sizə məxsusdur. Mağazanı sildikdə məlumatlar 30 gün saxlanılır, sonra birdəfəlik silinir. Məlumatların işlənməsi Məxfilik siyasətində təsvir olunub."] },
    { h: "6. Məsuliyyətin məhdudlaşdırılması", p: ["Xidmət “olduğu kimi” təqdim olunur. Fasiləsiz işləməyə zəmanət verilmir. Məsuliyyət qanunla icazə verilən həddədək məhdudlaşır."] },
    { h: "7. Şərtlərin dəyişməsi və hüquq", p: ["Şərtlər dəyişə bilər, mühüm dəyişikliklər barədə qeydiyyatdan keçmiş nömrəyə məlumat veriləcək. Tətbiq olunan hüquq Azərbaycan Respublikasının qanunvericiliyidir. Əlaqə: [e-poçt və ya telefon]."] },
  ],
};
const AZ_PRIVACY: Doc = {
  title: "Məxfilik siyasəti",
  sections: [
    { h: "1. Hansı məlumatları toplayırıq", p: ["Satıcı qeydiyyatında: ad, telefon nömrəsi və mağaza ünvanı. İstifadə zamanı: texniki giriş qeydləri. Mağazanızın müştəri məlumatları (ad, telefon, ünvan, sifarişlər) mağazanız adından saxlanılır."] },
    { h: "2. Nə üçün istifadə edirik", p: ["Hesabı yaratmaq, WhatsApp ilə təsdiq kodu göndərmək, xidməti göstərmək, təhlükəsizliyi qorumaq və sizinlə əlaqə saxlamaq üçün."] },
    { h: "3. Müştəri məlumatları", p: ["Mağazanızın müştərilərinin məlumatlarına görə məlumat nəzarətçisi sizsiniz, platforma isə onları yalnız sizin adınızdan və xidməti göstərmək üçün işləyir. Müştərilərinizə öz məxfilik siyasətinizi göstərməlisiniz (mağazanıza avtomatik əlavə olunan qaralama səhifə var)."] },
    { h: "4. Üçüncü tərəflər", p: ["Məlumatlar satılmır. Xidmət üçün lazım olan təchizatçılara (hosting, verilənlər bazası, WhatsApp mesajlaşma) yalnız zəruri həcmdə ötürülür."] },
    { h: "5. Saxlama müddəti", p: ["Məlumatlar hesab aktiv olduqca saxlanılır. Mağaza silindikdən 30 gün sonra birdəfəlik silinir, qanunla tələb olunan qeydlər istisna olmaqla."] },
    { h: "6. Hüquqlarınız", p: ["Məlumatlarınıza baxmaq, düzəltdirmək və sildirmək üçün bizimlə əlaqə saxlayın: [e-poçt və ya telefon]."] },
  ],
};
const RU_TERMS: Doc = {
  title: "Условия использования",
  sections: [
    { h: "1. Сервис", p: ["Платформа предоставляет продавцам интернет-магазин, кассу, складской учёт и управление заказами. Услугу оказывает [юридическое название оператора, VÖEN]."] },
    { h: "2. Аккаунт и ответственность", p: ["Телефон и имя при регистрации должны быть верными. Вы отвечаете за товары, цены, тексты и отношения с покупателями в своём магазине."] },
    { h: "3. Пробный период и оплата", p: ["Новым магазинам даётся бесплатный пробный период. После него действует оплата по выбранному тарифу, ежемесячная или годовая. Тарифы и лимиты указаны на сайте и могут меняться с предварительным уведомлением."] },
    { h: "4. Запрещённое использование", p: ["Запрещены продажа незаконных товаров, обман, угрозы безопасности сервиса и злоупотребление чужими данными. Нарушение может привести к приостановке магазина."] },
    { h: "5. Данные и удаление магазина", p: ["Данные магазина принадлежат вам. После удаления магазина данные хранятся 30 дней, затем удаляются безвозвратно. Обработка данных описана в Политике конфиденциальности."] },
    { h: "6. Ограничение ответственности", p: ["Сервис предоставляется «как есть», бесперебойная работа не гарантируется. Ответственность ограничивается в пределах, допустимых законом."] },
    { h: "7. Изменения и право", p: ["Условия могут меняться, о существенных изменениях мы сообщим на номер, указанный при регистрации. Применимое право: законодательство Азербайджанской Республики. Контакты: [e-mail или телефон]."] },
  ],
};
const RU_PRIVACY: Doc = {
  title: "Политика конфиденциальности",
  sections: [
    { h: "1. Какие данные мы собираем", p: ["При регистрации продавца: имя, номер телефона и адрес магазина. При использовании: технические журналы входа. Данные покупателей вашего магазина (имя, телефон, адрес, заказы) хранятся от имени вашего магазина."] },
    { h: "2. Зачем мы их используем", p: ["Чтобы создать аккаунт, отправить код подтверждения в WhatsApp, оказывать услугу, обеспечивать безопасность и связываться с вами."] },
    { h: "3. Данные покупателей", p: ["Контролёр данных ваших покупателей — вы, платформа обрабатывает их только от вашего имени для оказания услуги. Вы должны показывать покупателям свою политику конфиденциальности (в магазин автоматически добавляется черновая страница)."] },
    { h: "4. Третьи стороны", p: ["Данные не продаются. Необходимым поставщикам (хостинг, база данных, отправка сообщений в WhatsApp) они передаются только в нужном объёме."] },
    { h: "5. Срок хранения", p: ["Данные хранятся, пока аккаунт активен. Через 30 дней после удаления магазина они удаляются безвозвратно, кроме записей, которые требует закон."] },
    { h: "6. Ваши права", p: ["Чтобы посмотреть, исправить или удалить свои данные, свяжитесь с нами: [e-mail или телефон]."] },
  ],
};

export const LEGAL: Record<LandingLocale, Legal> = {
  az: { draft: "Qaralama: hüquqşünas tərəfindən yoxlanılmayıb.", updated: "Versiya: 2026-12 (qaralama)", back: "Ana səhifə", docs: { terms: AZ_TERMS, privacy: AZ_PRIVACY } },
  ru: { draft: "Черновик: юристом не проверен.", updated: "Версия: 2026-12 (черновик)", back: "На главную", docs: { terms: RU_TERMS, privacy: RU_PRIVACY } },
};
