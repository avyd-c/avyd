"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  supplierSchema,
  SupplierInput,
  SupplierValues,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createSupplier, updateSupplier } from "@/store/supplier/action";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import {
  supplierFormDefaults,
  toCreateSupplierBody,
  toUpdateSupplierBody,
  type SupplierType,
} from "../suppliers";

/**
 * Create/edit one supplier (#204). The same form serves both modes: on edit it
 * also exposes the active flag, and the exact request bodies are built by the
 * pure helpers in `../suppliers`. RHF + zod via `supplierSchema` and the shared
 * `forms/fields` vocabulary, per frontend/AGENTS.md §4.
 */
export function SupplierForm({
  supplier,
  onClose,
}: {
  supplier?: SupplierType | null;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.supplier.pending);
  const isEdit = Boolean(supplier);

  const form = useForm<SupplierInput, unknown, SupplierValues>({
    resolver: zodResolver(supplierSchema),
    defaultValues: supplierFormDefaults(supplier),
    mode: "onChange",
  });

  const onSubmit = async (data: SupplierValues) => {
    try {
      const res = supplier
        ? await dispatch(
            updateSupplier(toUpdateSupplierBody(supplier.id, data))
          ).unwrap()
        : await dispatch(createSupplier(toCreateSupplierBody(data))).unwrap();
      notifySuccess(
        res.message,
        isEdit ? "تأمین‌کننده ویرایش شد" : "تأمین‌کننده ساخته شد"
      );
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="name"
          label="نام تأمین‌کننده"
          requirement="required"
          placeholder="مثلاً آرد تهران"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField
            control={form.control}
            name="phone"
            label="شماره تماس"
            requirement="optional"
            placeholder="۰۹۱۲…"
            inputMode="tel"
          />
          <InputField
            control={form.control}
            name="email"
            label="ایمیل"
            requirement="optional"
            placeholder="supplier@example.com"
            dir="ltr"
            type="email"
          />
        </div>
        <InputField
          control={form.control}
          name="address"
          label="آدرس"
          requirement="optional"
          placeholder="آدرس تأمین‌کننده"
        />
        <InputField
          control={form.control}
          name="notes"
          label="توضیحات"
          requirement="optional"
          placeholder="یادداشت داخلی"
        />
        {isEdit && (
          <CheckBoxField
            control={form.control}
            name="isActive"
            label="تأمین‌کننده فعال است"
          />
        )}
        {form.formState.errors.root && (
          <p className="text-red-500 text-sm">
            {form.formState.errors.root.message}
          </p>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
