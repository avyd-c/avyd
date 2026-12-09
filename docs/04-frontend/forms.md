# فرم‌ها (فرانت‌اند)

<div dir="rtl">

## الگو

`react-hook-form` + `zod` (`@hookform/resolvers`). هر فرم یک zod schema دارد.

## مثال

```tsx
const schema = z.object({ name: z.string().min(1) });
const form = useForm({ resolver: zodResolver(schema) });
```

## قواعد

- سرور state در Redux (نه React Query).
- Toast با `notifySuccess`/`notifyError`.
- Persian user-facing strings.
- `dark:` روی هر رنگ.
- RTL-aware (ps-/pe-).

## به‌روزرسانی

- فرم جدید → schema در `features/<domain>/schemas/`

</div>
