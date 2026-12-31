import type { menuCategoryType, menuType } from "@/store/menu/menuSlice";

/**
 * The sample menu behind `/demo`: a fixed cafe menu the visitor browses
 * exactly as a diner would — categories, search, an unavailable item, an
 * item with option groups and a working local cart — without registering
 * and without any backend menu existing. Prices are plain toman amounts,
 * like every wire menu; there are no uploads, so the theme fallback tiles
 * paint instead of images.
 */
const categories: menuCategoryType[] = [
  {
    id: "demo-cat-hot",
    name: "نوشیدنی‌های گرم",
    image: "",
    items: [
      {
        id: "demo-item-latte",
        name: "کافه لاته",
        description: "اسپرسوی دوبل با شیر بخارپز و فوم نرم",
        price: 85000,
        image: "",
        available: true,
        optionGroups: [
          {
            name: "اندازه",
            required: true,
            options: [
              { name: "کوچک", priceDelta: 0 },
              { name: "بزرگ", priceDelta: 30000 },
            ],
          },
          {
            name: "شیر",
            required: false,
            options: [
              { name: "شیر معمولی", priceDelta: 0 },
              { name: "شیر بادام", priceDelta: 20000 },
            ],
          },
        ],
      },
      {
        id: "demo-item-cappuccino",
        name: "کاپوچینو",
        description: "فوم شیر غلیظ و پودر کاکائو روی اسپرسو",
        price: 80000,
        image: "",
        available: true,
      },
      {
        id: "demo-item-espresso",
        name: "اسپرسوی دوبل",
        description: "برای عاشقان طعم خالص قهوه",
        price: 65000,
        image: "",
        available: true,
      },
      {
        id: "demo-item-masala",
        name: "چای ماسالا",
        description: "چای سیاه با دارچین، هل و زنجبیل تازه",
        price: 70000,
        image: "",
        available: true,
      },
    ],
  },
  {
    id: "demo-cat-cold",
    name: "نوشیدنی‌های سرد",
    image: "",
    items: [
      {
        id: "demo-item-ice-latte",
        name: "آیس لاته",
        description: "اسپرسوی سرد با شیر و یخ؛ انتخاب تابستانی کافه",
        price: 95000,
        image: "",
        available: true,
      },
      {
        id: "demo-item-smoothie",
        name: "اسموتی توت‌فرنگی",
        description: "توت‌فرنگی تازه، ماست یونانی و موز",
        price: 110000,
        image: "",
        available: true,
      },
      {
        id: "demo-item-lemonade",
        name: "لیموناد نعنا",
        description: "لیموترش تازه با برگ نعنای کوبیده",
        price: 60000,
        image: "",
        available: true,
      },
    ],
  },
  {
    id: "demo-cat-dessert",
    name: "دسر و کیک",
    image: "",
    items: [
      {
        id: "demo-item-choc-cake",
        name: "کیک شکلاتی",
        description: "بافت نرم با گاناش شکلات تلخ",
        price: 65000,
        image: "",
        available: true,
      },
      {
        id: "demo-item-cheesecake",
        name: "چیزکیک توت‌فرنگی",
        description: "پایه بیسکوئیت کره‌ای و سس توت‌فرنگی خانگی",
        price: 75000,
        image: "",
        available: true,
      },
      {
        id: "demo-item-tiramisu",
        name: "تیرامیسو",
        description: "امروز تمام شده؛ فردا تازه برمی‌گردد",
        price: 90000,
        image: "",
        available: false,
      },
    ],
  },
];

export const DEMO_MENU_SLUG = "demo-avyd";

export const DEMO_MENU: menuType = {
  id: "demo-menu-avyd",
  name: "کافه آفتاب",
  userId: "demo",
  image: "",
  slug: DEMO_MENU_SLUG,
  orderingEnabled: true,
  theme: "classic",
  accent: null,
  cardStyle: null,
  description: "نوشیدنی، دسر و حال خوب؛ هر روز از ۷ صبح تا ۱۱ شب",
  languages: ["fa"],
  defaultLanguage: "fa",
  lang: "fa",
  categoriesCount: categories.length,
  itemsCount: categories.reduce((sum, c) => sum + c.items.length, 0),
  categories,
};
