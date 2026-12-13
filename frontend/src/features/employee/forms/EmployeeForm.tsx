"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createEmployeeSchema,
  CreateEmployeeInput,
  CreateEmployeeValues,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { useAppDispatch } from "@/store/hooks";
import { createEmployee } from "@/store/employee/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { RegisterPicker, type RegisterOption } from "./RegisterPicker";
import { CapabilityPicker } from "./CapabilityPicker";
import { toggleCapability, type EmployeeCapability } from "../capabilities";

export function EmployeeForm({
  registers,
  onClose,
}: {
  registers: RegisterOption[];
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const form = useForm<CreateEmployeeInput, unknown, CreateEmployeeValues>({
    resolver: zodResolver(createEmployeeSchema),
    defaultValues: {
      name: "",
      username: "",
      password: "",
      position: "",
      cashRegisterIds: [],
      permissions: [],
    },
    mode: "onChange",
  });

  const selected = form.watch("cashRegisterIds") ?? [];
  const toggleRegister = (id: string) => {
    form.setValue(
      "cashRegisterIds",
      selected.includes(id)
        ? selected.filter((value) => value !== id)
        : [...selected, id],
      { shouldValidate: true },
    );
  };

  const permissions = form.watch("permissions") ?? [];
  const permissionsError = form.formState.errors.permissions?.message;
  const togglePermission = (code: EmployeeCapability) => {
    form.setValue("permissions", toggleCapability(permissions, code), {
      shouldValidate: true,
    });
  };

  const onSubmit = async (data: CreateEmployeeValues) => {
    try {
      const res = await dispatch(createEmployee(data)).unwrap();
      notifySuccess(res.message, "کارمند با موفقیت ایجاد شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField
            control={form.control}
            name="name"
            label="نام"
            requirement="required"
            placeholder="مثلاً علی رضایی"
          />
          <InputField
            control={form.control}
            name="position"
            label="سمت"
            requirement="optional"
            placeholder="مثلاً صندوق‌دار"
          />
        </div>
        <InputField
          control={form.control}
          name="username"
          label="نام کاربری"
          requirement="required"
          placeholder="مثلاً ali"
          dir="ltr"
        />
        <InputField
          control={form.control}
          name="password"
          label="رمز عبور"
          requirement="required"
          placeholder="حداقل ۶ حرف"
          type="password"
        />
        <div>
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2">
            صندوق‌های مجاز
          </p>
          <RegisterPicker
            registers={registers}
            selected={selected}
            onToggle={toggleRegister}
          />
          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
            کارمند فقط روی صندوق‌های انتخاب‌شده می‌تواند شیفت باز کند و سفارش
            ثبت کند.
          </p>
        </div>
        <div>
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300 mb-2">
            دسترسی‌ها
          </p>
          <CapabilityPicker
            selected={permissions}
            onToggle={togglePermission}
          />
          {permissionsError && (
            <p className="mt-2 text-red-500 text-sm">{permissionsError}</p>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition"
        >
          انصراف
        </button>
        <button
          type="submit"
          disabled={form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {form.formState.isSubmitting ? "در حال ذخیره..." : "افزودن کارمند"}
        </button>
      </div>
    </form>
  );
}
