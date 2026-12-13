"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  customerNotesSchema,
  type CustomerNotesInput,
  type CustomerNotesValues,
} from "../schemas";
import { buildCustomerNotesPayload } from "../detail";
import { preferencesToText } from "../preferences";
import type { CustomerType } from "../types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateCustomer } from "@/store/customer/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";

/**
 * The notes tab: the owner's note plus the free-form CRM preferences, saved
 * through `POST /customer/update`. The payload is built by the pure
 * `buildCustomerNotesPayload`, so an unparseable preferences box is caught
 * before it can reach the API.
 */
export function CustomerNotesForm({
  customer,
  onSaved,
}: {
  customer: CustomerType;
  onSaved: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.customer.pending);

  const form = useForm<CustomerNotesInput, unknown, CustomerNotesValues>({
    resolver: zodResolver(customerNotesSchema),
    defaultValues: {
      notes: customer.notes ?? "",
      preferences: preferencesToText(customer.preferences),
    },
    mode: "onChange",
  });

  const onSubmit = async (values: CustomerNotesValues) => {
    const payload = buildCustomerNotesPayload(
      customer._id,
      values.notes,
      values.preferences,
    );
    if (!payload.ok) {
      form.setError("preferences", { message: payload.message });
      return;
    }
    try {
      const res = await dispatch(updateCustomer(payload.body)).unwrap();
      notifySuccess(res.message, "یادداشت مشتری ذخیره شد");
      onSaved();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  const notesError = form.formState.errors.notes;
  const preferencesError = form.formState.errors.preferences;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <div className="flex flex-col space-y-1">
        <label
          htmlFor="customer-notes"
          className="text-sm font-medium text-stone-700 dark:text-stone-300"
        >
          یادداشت مشتری
        </label>
        <textarea
          id="customer-notes"
          rows={4}
          maxLength={1000}
          placeholder="عادت‌ها، سفارش محبوب، هر چیزی که دفعه بعد یادت بماند..."
          {...form.register("notes")}
          aria-invalid={notesError ? true : undefined}
          aria-describedby={notesError ? "customer-notes-error" : undefined}
          className="w-full py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
        />
        {notesError && (
          <p id="customer-notes-error" className="text-red-500 text-sm">
            {notesError.message}
          </p>
        )}
        <p className="text-xs text-stone-500 dark:text-stone-400">
          حداکثر ۱۰۰۰ حرف
        </p>
      </div>

      <div className="flex flex-col space-y-1">
        <label
          htmlFor="customer-preferences"
          className="text-sm font-medium text-stone-700 dark:text-stone-300"
        >
          تنظیمات و سلیقه‌ها (JSON)
        </label>
        <textarea
          id="customer-preferences"
          rows={5}
          dir="ltr"
          placeholder={'{"tags": ["وفادار"], "allergy": "بادام"}'}
          {...form.register("preferences")}
          aria-invalid={preferencesError ? true : undefined}
          aria-describedby={
            preferencesError ? "customer-preferences-error" : undefined
          }
          className="w-full py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm font-mono text-stone-800 dark:text-stone-100"
        />
        {preferencesError && (
          <p id="customer-preferences-error" className="text-red-500 text-sm">
            {preferencesError.message}
          </p>
        )}
        <p className="text-xs text-stone-500 dark:text-stone-400">
          یک شیء کلید-مقدار؛ خالی بگذارید تا پاک شود. مثال:{" "}
          <span dir="ltr" className="font-mono">
            {'{"tags": ["وفادار"]}'}
          </span>
        </p>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره یادداشت"}
        </button>
      </div>
    </form>
  );
}
