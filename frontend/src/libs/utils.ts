export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function objectToFormData(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  obj: any,
  form?: FormData,
  namespace?: string
): FormData {
  const formData = form || new FormData();

  for (const key in obj) {
    if (!obj.hasOwnProperty(key)) continue;

    const formKey = namespace ? `${namespace}[${key}]` : key;
    const value = obj[key];

    if (value instanceof Date) {
      // تاریخ رو به string تبدیل می‌کنیم
      formData.append(formKey, value.toISOString());
    } else if (value instanceof File || value instanceof Blob) {
      // برای فایل‌ها مستقیم اضافه می‌کنیم
      formData.append(formKey, value);
    } else if (typeof value === "object" && value !== null) {
      if (Array.isArray(value)) {
        if (value.length === 0) {
          formData.append(formKey, "[]");
        }
      }
      // برای آبجکت یا آرایه، بازگشتی صدا می‌زنیم
      objectToFormData(value, formData, formKey);
    } else if (value !== undefined && value !== null) {
      // مقادیر primitive
      formData.append(formKey, String(value));
    }
  }

  return formData;
}
