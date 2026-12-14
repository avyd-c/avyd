"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  waitlistFormSchema,
  type WaitlistFormInput,
  type WaitlistFormValues,
} from "../schemas";
import { waitlistCreatePayload } from "../payloads";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createWaitlistEntry } from "@/store/tables/action";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";

/** Add a walk-in party to the waitlist. */
export function WaitlistForm({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.tables.pending);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<WaitlistFormInput, unknown, WaitlistFormValues>({
    resolver: zodResolver(waitlistFormSchema),
    defaultValues: {
      customerName: "",
      customerPhone: "",
      partySize: 2,
      notes: "",
    },
    mode: "onChange",
  });

  const onSubmit = async (values: WaitlistFormValues) => {
    setServerError(null);
    try {
      const res = await dispatch(
        createWaitlistEntry(waitlistCreatePayload(values))
      ).unwrap();
      notifySuccess(res.message, "مشتری به لیست انتظار اضافه شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      setServerError(getApiMessage(err, "افزودن به لیست انتظار انجام نشد"));
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="customerName"
          label="نام مشتری"
          requirement="required"
          placeholder="نام و نام خانوادگی"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField
            control={form.control}
            name="customerPhone"
            label="شماره تلفن"
            requirement="optional"
            placeholder="۰۹۱۲..."
            dir="ltr"
          />
          <NumericField
            control={form.control}
            name="partySize"
            label="تعداد مهمانان"
            requirement="required"
            placeholder="مثلاً ۲"
          />
        </div>
        <InputField
          control={form.control}
          name="notes"
          label="یادداشت"
          requirement="optional"
          placeholder="مثلاً با ویلچر"
        />

        {form.formState.errors.root?.message && (
          <p className="text-red-500 text-sm">
            {form.formState.errors.root.message}
          </p>
        )}
        {serverError && <p className="text-red-500 text-sm">{serverError}</p>}
      </div>

      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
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
            : "افزودن"}
        </button>
      </div>
    </form>
  );
}
