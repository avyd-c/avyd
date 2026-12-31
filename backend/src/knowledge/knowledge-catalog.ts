/**
 * The capability catalog: what Avid has, per platform (سند §۲).
 *
 * This is the «آیا آوید این قابلیت را دارد؟» half of the answer — the catalog
 * half, never a tenant's live state. «برای مجموعهٔ من فعال است؟» is a different
 * question answered from the owner's real subscription (§۲), and the assistant
 * is told to keep the two apart.
 *
 * Every row is read off the shipped product: a web path exists only when the
 * dashboard page exists, a mobile path only when the Flutter feature exists
 * (`mobile/AGENTS.md`: menu editing and inventory screens are not built yet),
 * and a disabled section says so instead of being sold as ready — campaigns
 * are the standing example (`frontend/src/app/dashboard/campaigns/page.tsx`
 * redirects away; the backend stays). A `null` path is a fact to state with
 * the real alternative, never a gap to paper over (سند §۲).
 */
export interface KnowledgeCapability {
  /** Stable topic id the retrieval and the model refer to. */
  topic: string;
  /** Owner-facing Persian title. */
  title: string;
  /** One-line Persian summary of what the capability does. */
  summary: string;
  /** Dashboard route when the web panel ships it; `null` when it does not. */
  webPath: string | null;
  /** Mobile feature route when the app ships it; `null` when it does not. */
  mobilePath: string | null;
  /** Whether the web panel actually offers it today. */
  publishedWeb: boolean;
  /** Whether the mobile app actually offers it today. */
  publishedMobile: boolean;
  /**
   * Plan feature gate proven by the owning module, when one exists.
   * `null` means no gate is claimed here — the catalog never invents a price,
   * limit or expiry (§۲: وضعیت حساب حدس زده نمی‌شود).
   */
  planGate: string | null;
  /** Prerequisites the owner must satisfy first, in Persian. */
  prerequisites: string;
}

export const KNOWLEDGE_CAPABILITIES: readonly KnowledgeCapability[] = [
  {
    topic: 'menu',
    title: 'منو، دسته و آیتم',
    summary: 'ساخت منو و دسته، افزودن و ویرایش آیتم، قیمت و وضعیت نمایش',
    webPath: '/dashboard/menus',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'در وب از منوی «منوها» انجام می‌شود؛ در اپ موبایل مشاهدهٔ منو هست اما ویرایش و ساخت آیتم هنوز وجود ندارد.',
  },
  {
    topic: 'recipe',
    title: 'رسپی و بهای تمام‌شده',
    summary: 'تعریف مواد و مقدار هر آیتم و محاسبهٔ هزینهٔ یک پرس',
    webPath: '/dashboard/recipes',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: 'inventory',
    prerequisites:
      'در وب از «رسپی‌ها» انجام می‌شود و به فعال‌بودن انبار نیاز دارد؛ در اپ موبایل هنوز صفحه‌ای ندارد.',
  },
  {
    topic: 'orders-pos',
    title: 'سفارش و صندوق فروش (POS)',
    summary: 'ثبت سفارش دستی و صندوق، پیگیری وضعیت و پرداخت',
    webPath: '/dashboard/pos',
    mobilePath: '/orders',
    publishedWeb: true,
    publishedMobile: true,
    planGate: 'orders',
    prerequisites:
      'ثبت سفارش حضوری از POS وب و فید سفارش موبایل انجام می‌شود؛ تغییر وضعیت سفارش در پنل یا گفتگو با تأیید ممکن است.',
  },
  {
    topic: 'kitchen',
    title: 'آشپزخانه',
    summary: 'صف آماده‌سازی و ایستگاه‌ها',
    webPath: '/dashboard/kitchen',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'در وب از بخش «آشپزخانه»؛ در اپ موبایل صفحهٔ آشپزخانه وجود ندارد.',
  },
  {
    topic: 'tables-reservations',
    title: 'میز و رزرو',
    summary: 'تعریف میز، ظرفیت و ثبت یا جابه‌جایی رزرو',
    webPath: '/dashboard/tables',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'در وب از «میزها» و «رزروها» انجام می‌شود؛ در اپ موبایل هنوز نیست.',
  },
  {
    topic: 'inventory',
    title: 'انبار و موجودی',
    summary: 'کالا، موجودی، کمبود، انقضا و ورود خرید',
    webPath: '/dashboard/inventory',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: 'inventory',
    prerequisites:
      'در وب از «انبار» انجام می‌شود و به فعال‌بودن قابلیت انبار در پلن نیاز دارد؛ صفحهٔ انبار موبایل هنوز ساخته نشده است.',
  },
  {
    topic: 'purchases',
    title: 'خرید و تأمین‌کننده',
    summary: 'پیشنهاد خرید، سفارش خرید و رسید دریافت',
    webPath: '/dashboard/purchases',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: 'inventory',
    prerequisites:
      'در وب از «خریدها» و «پیشنهاد خرید» انجام می‌شود؛ دستیار پیش‌نویس آماده می‌کند و هیچ سفارشی را بدون تأیید مالک ارسال نمی‌کند.',
  },
  {
    topic: 'cash-register-shift',
    title: 'صندوق و شیفت',
    summary: 'تعریف صندوق، شروع و پایان شیفت و مغایرت نقد',
    webPath: '/dashboard/cash-registers',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'در وب از «صندوق‌ها» و «شیفت من» انجام می‌شود؛ شیفت به نام کارمند ثبت می‌شود و دستیار به‌جای کارمند اقدامی انجام نمی‌دهد.',
  },
  {
    topic: 'employees',
    title: 'کارکنان',
    summary: 'تعریف کارمند، نقش و دسترسی و تخصیص صندوق',
    webPath: '/dashboard/employees',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'در وب از «کارکنان» انجام می‌شود؛ نام کاربری و رمز عبور کارمند از گفتگو جمع‌آوری نمی‌شود و باید در پنل وارد شود.',
  },
  {
    topic: 'customers-debts',
    title: 'مشتری، نسیه و وفاداری',
    summary: 'مشاهدهٔ مشتری، ماندهٔ بدهی و امتیاز وفاداری',
    webPath: '/dashboard/customers',
    mobilePath: '/debts',
    publishedWeb: true,
    publishedMobile: true,
    planGate: 'orders',
    prerequisites:
      'در وب از «مشتری‌ها» و «بدهی‌ها» و در موبایل از بخش بدهی‌ها انجام می‌شود.',
  },
  {
    topic: 'expenses',
    title: 'هزینه‌ها',
    summary: 'ثبت و دسته‌بندی هزینه‌های کسب‌وکار',
    webPath: '/dashboard/expenses',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites: 'در وب از «هزینه‌ها» انجام می‌شود.',
  },
  {
    topic: 'reports',
    title: 'گزارش‌ها',
    summary: 'فروش، روند، سود و زیان و تحلیل منو',
    webPath: '/dashboard/reports',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: 'orders',
    prerequisites:
      'عدد گزارش دستیار دقیقاً عدد داشبورد است و از همان بازه و فیلتر خوانده می‌شود.',
  },
  {
    topic: 'ratings-complaints',
    title: 'امتیاز و شکایت',
    summary: 'روند امتیاز مشتری و رسیدگی به شکایت‌ها',
    webPath: '/dashboard/ratings',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'در وب از «امتیازها» و «شکایت‌ها» انجام می‌شود؛ متن شکایت پیش‌فرض به مدل داده نمی‌شود.',
  },
  {
    topic: 'campaigns',
    title: 'کمپین و پیام‌رسانی',
    summary: 'کمپین پیامکی به مشتریان',
    webPath: null,
    mobilePath: null,
    publishedWeb: false,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'بخش کمپین در حال حاضر در پنل غیرفعال است و مسیر آماده‌ای برای ارسال ندارد؛ دستیار آن را قابلیت آماده معرفی نمی‌کند.',
  },
  {
    topic: 'media',
    title: 'کتابخانهٔ رسانه',
    summary: 'تصویرهای منو و رسیدها',
    webPath: '/dashboard/media',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites: 'در وب از «رسانه‌ها» انجام می‌شود.',
  },
  {
    topic: 'settings-subscription',
    title: 'تنظیمات، حساب و اشتراک',
    summary: 'تنظیمات کسب‌وکار، صورتحساب و وضعیت اشتراک',
    webPath: '/dashboard/settings',
    mobilePath: null,
    publishedWeb: true,
    publishedMobile: false,
    planGate: null,
    prerequisites:
      'خرید یا تمدید اشتراک و تنظیمات امنیتی فقط از مسیر اصلی آوید انجام می‌شود، نه از گفتگو.',
  },
  {
    topic: 'assistant',
    title: 'دستیار هوشمند آوید',
    summary: 'پاسخ به سؤال محصول، گزارش زنده و اقدام با تأیید مالک',
    webPath: '/dashboard/assistant',
    mobilePath: '/assistant',
    publishedWeb: true,
    publishedMobile: true,
    planGate: null,
    prerequisites:
      'دستیار فقط برای صاحب کسب‌وکار است؛ مصرف آن از سهمیهٔ اشتراک کم می‌شود و تغییر داده فقط با پیش‌نمایش و تأیید مالک انجام می‌شود.',
  },
];

/** One capability by topic, or `undefined` when the topic is unknown. */
export function findCapability(topic: string): KnowledgeCapability | undefined {
  const wanted = topic.trim().toLowerCase();
  return KNOWLEDGE_CAPABILITIES.find((row) => row.topic === wanted);
}

/**
 * The platforms a capability is actually published on, for the answer text:
 * `web`, `mobile`, both, or neither — stated, never smoothed over (§۲).
 */
export function capabilityPlatforms(capability: KnowledgeCapability): string {
  if (capability.publishedWeb && capability.publishedMobile)
    return 'web+mobile';
  if (capability.publishedWeb) return 'web';
  if (capability.publishedMobile) return 'mobile';
  return 'none';
}
