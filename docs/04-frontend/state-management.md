# State Management (فرانت‌اند)

<div dir="rtl">

## Sliceها (۱۲ slice در `store/index.ts`)

| slice | persist؟ | محتوا |
| --- | --- | --- |
| `auth` | ✅ | isAuthenticated |
| `ui` | ✅ | وضعیت رابط (منوی کناری) |
| `user` | ❌ | پروفایل کاربر |
| `menu` | ❌ | منوها، منوی عمومی، draft ویرایشگر |
| `order` | ❌ | سفارش‌ها، فید زنده، خلاصه، سفارش پیگیری‌شده |
| `inventory` | ❌ | کالاها، تراکنش‌ها، رسپه |
| `assistant` | ❌ | گفتگوی دستیار (با reload پاک می‌شود) |
| `push` | ❌ | کلید VAPID و وضعیت اشتراک |
| `subscription` | ❌ | پلن و اشتراک |
| `employee` | ❌ | کارکنان |
| `cashRegister` | ❌ | صندوق‌ها |
| `shift` | ❌ | شیفت‌ها |

## قواعد

- وضعیت سرور در Redux است، نه React Query (`@tanstack/react-query` وابستگی نیست و نباید اضافه شود).
- Thunkها در `store/<domain>/action.ts`.
- `pending`/`error` روی هر slice.
- `notifySuccess`/`notifyError` برای toast.
- کاربر م-facing فارسی.

## persist

`redux-persist` با `whitelist: ["ui", "auth"]`.

## به‌روزرسانی

- slice جدید → `store/index.ts` + این جدول

</div>
