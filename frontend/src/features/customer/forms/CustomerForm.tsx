"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  customerProfileMode,
  customerProfileSchema,
  type CustomerProfileInput,
  type CustomerProfileValues,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createCustomer, updateCustomer } from "@/store/customer/action";
import type { CustomerType } from "../types";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";

/**
 * Create and edit share one form: `customer` present means the id travels in
 * the body and the submit hits `POST /customer/update`; absent means
 * `POST /customer/create`. Notes and preferences are edited on the detail page,
 * not here.
 */
export function CustomerForm({
  customer,
  onDone,
}: {
  customer?: CustomerType;
  onDone: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.customer.pending);

  const form = useForm<CustomerProfileInput, unknown, CustomerProfileValues>({
    resolver: zodResolver(customerProfileSchema),
    defaultValues: {
      id: customer?._id ?? "",
      name: customer?.name ?? "",
      phone: customer?.phone ?? "",
      marketingOptOut: customer?.marketingOptOut ?? false,
    },
    mode: "onChange",
  });

  const onSubmit = async (values: CustomerProfileValues) => {
    try {
      const target = customerProfileMode(values.id);
      const res =
        target.mode === "update"
          ? await dispatch(
              updateCustomer({
                id: target.id,
                name: values.name,
                phone: values.phone,
                marketingOptOut: values.marketingOptOut,
              }),
            ).unwrap()
          : await dispatch(
              createCustomer({ name: values.name, phone: values.phone }),
            ).unwrap();
      notifySuccess(
        res.message,
        customer ? "اطلاعات مشتری به‌روزرسانی شد" : "مشتری اضافه شد",
      );
      onDone();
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
          label="نام مشتری"
          requirement="required"
          placeholder="مثلاً سارا محمدی"
        />
        <InputField
          control={form.control}
          name="phone"
          label="شماره موبایل"
          requirement="required"
          placeholder="09123456789"
          dir="ltr"
          inputMode="tel"
        />
        <label className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-200 cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-stone-300 dark:border-white/10 text-ember-500 focus:ring-ember-500"
            {...form.register("marketingOptOut")}
          />
          لغو دریافت پیام‌های تبلیغاتی (کمپین)
        </label>

        <p className="text-xs text-stone-500 dark:text-stone-400">
          شماره با پیش‌شماره +98 یا 0098 و با ارقام فارسی هم پذیرفته می‌شود و
          نهایتاً به شکل{" "}
          <span dir="ltr" className="font-mono">
            09xxxxxxxxx
          </span>{" "}
          ذخیره می‌شود.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onDone}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition motion-reduce:transition-none"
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
            : customer
              ? "ذخیره تغییرات"
              : "افزودن مشتری"}
        </button>
      </div>
    </form>
  );
}
