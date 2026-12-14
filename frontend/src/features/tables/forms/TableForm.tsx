"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  tableFormSchema,
  type TableFormInput,
  type TableFormValues,
} from "../schemas";
import { tableCreatePayload, tableToFormValues, tableUpdatePayload } from "../payloads";
import type { FloorSectionType, TableType } from "../types";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createTable, updateTable } from "@/store/tables/action";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";

interface TableFormProps {
  /** Existing table for edit; null/absent for create. */
  table?: TableType | null;
  /** Preselects the section when the create action starts inside a group. */
  defaultFloorSectionId?: string;
  floorSections: FloorSectionType[];
  onClose: () => void;
}

/** Create/edit modal body for one dining-room table. */
export function TableForm({
  table,
  defaultFloorSectionId,
  floorSections,
  onClose,
}: TableFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.tables.pending);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<TableFormInput, unknown, TableFormValues>({
    resolver: zodResolver(tableFormSchema),
    defaultValues: table
      ? tableToFormValues(table)
      : {
          label: "",
          capacity: 2,
          floorSectionId: defaultFloorSectionId ?? "",
          isActive: true,
        },
    mode: "onChange",
  });

  const onSubmit = async (values: TableFormValues) => {
    setServerError(null);
    try {
      const res = table
        ? await dispatch(updateTable(tableUpdatePayload(table._id, values))).unwrap()
        : await dispatch(createTable(tableCreatePayload(values))).unwrap();
      notifySuccess(res.message, table ? "میز ویرایش شد" : "میز ثبت شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      setServerError(getApiMessage(err, "ذخیره میز انجام نشد"));
      notifyError(err);
    }
  };

  const sectionOptions = [
    { value: "", label: "بدون بخش" },
    ...floorSections.map((section) => ({
      value: section._id,
      label: section.name,
    })),
  ];

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField
            control={form.control}
            name="label"
            label="شماره یا نام میز"
            requirement="required"
            placeholder="مثلاً ۱۲ یا تراس ۳"
          />
          <NumericField
            control={form.control}
            name="capacity"
            label="ظرفیت (نفر)"
            requirement="required"
            placeholder="مثلاً ۴"
          />
        </div>

        <SelectInput
          control={form.control}
          name="floorSectionId"
          label="بخش سالن"
          options={sectionOptions}
        />

        <CheckBoxField
          control={form.control}
          name="isActive"
          label="میز فعال است"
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
            : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
