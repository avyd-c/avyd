"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  floorSectionFormSchema,
  type FloorSectionFormInput,
  type FloorSectionFormValues,
} from "../schemas";
import {
  floorSectionCreatePayload,
  floorSectionToFormValues,
  floorSectionUpdatePayload,
} from "../payloads";
import type { FloorSectionType } from "../types";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createFloorSection, updateFloorSection } from "@/store/tables/action";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";

interface FloorSectionFormProps {
  /** Existing section for edit; null/absent for create. */
  section?: FloorSectionType | null;
  onClose: () => void;
}

/** Create/edit modal body for one named area of the dining room. */
export function FloorSectionForm({ section, onClose }: FloorSectionFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.tables.pending);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<
    FloorSectionFormInput,
    unknown,
    FloorSectionFormValues
  >({
    resolver: zodResolver(floorSectionFormSchema),
    defaultValues: section
      ? floorSectionToFormValues(section)
      : { name: "", sortOrder: 0 },
    mode: "onChange",
  });

  const onSubmit = async (values: FloorSectionFormValues) => {
    setServerError(null);
    try {
      const res = section
        ? await dispatch(
            updateFloorSection(floorSectionUpdatePayload(section._id, values))
          ).unwrap()
        : await dispatch(createFloorSection(floorSectionCreatePayload(values))).unwrap();
      notifySuccess(
        res.message,
        section ? "بخش سالن ویرایش شد" : "بخش سالن ثبت شد"
      );
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      setServerError(getApiMessage(err, "ذخیره بخش سالن انجام نشد"));
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="name"
          label="نام بخش"
          requirement="required"
          placeholder="مثلاً سالن اصلی یا تراس"
        />
        <NumericField
          control={form.control}
          name="sortOrder"
          label="ترتیب نمایش"
          placeholder="۰"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          بخش‌ها به ترتیب عدد کوچک‌تر در نقشه میزها نمایش داده می‌شوند.
        </p>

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
            : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
