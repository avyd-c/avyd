/**
 * Port of the objectToFormData helper from the old admin thunks
 * (frontend/src/store/admin/action.ts:60). Multipart bodies travel with
 * bracket paths (`user[name]`) because the backend's upload interceptor
 * reassembles them.
 */
export function objectToFormData(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  obj: any,
  form?: FormData,
  namespace?: string,
): FormData {
  const formData = form || new FormData();

  for (const key in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;

    const formKey = namespace ? `${namespace}[${key}]` : key;
    const value = obj[key];

    if (value instanceof Date) {
      formData.append(formKey, value.toISOString());
    } else if (value instanceof File || value instanceof Blob) {
      formData.append(formKey, value);
    } else if (typeof value === "object" && value !== null) {
      objectToFormData(value, formData, formKey);
    } else if (value !== undefined && value !== null) {
      formData.append(formKey, String(value));
    }
  }

  return formData;
}
