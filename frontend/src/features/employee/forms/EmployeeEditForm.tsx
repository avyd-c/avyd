"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  updateEmployeeSchema,
  UpdateEmployeeInput,
  UpdateEmployeeValues,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { useAppDispatch } from "@/store/hooks";
import { updateEmployee } from "@/store/employee/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { RegisterPicker, type RegisterOption } from "./RegisterPicker";

export type EditableEmployee = {
  _id: string;
  name?: string;
  username?: string;
  position?: string;
  isActive?: boolean;
  cashRegisters?: string[];
};

export function EmployeeEditForm({
  employee,
  registers,
  onClose,
}: {
  employee: EditableEmployee;
  registers: RegisterOption[];
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const form = useForm<UpdateEmployeeInput, unknown, UpdateEmployeeValues>({
    resolver: zodResolver(updateEmployeeSchema),
    defaultValues: {
      id: employee._id,
      name: employee.name ?? "",
      position: employee.position ?? "",
      isActive: employee.isActive !== false,
      password: "",
      cashRegisterIds: employee.cashRegisters ?? [],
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

  const onSubmit = async (data: UpdateEmployeeValues) => {
    const body: Record<string, unknown> = {
      id: employee._id,
      name: data.name,
      position: data.position,
      isActive: data.isActive,
      cashRegisterIds: data.cashRegisterIds ?? [],
    };
    // A blank password means "keep the current one", never "set an empty one".
    if (data.password) body.password = data.password;

    try {
      const res = await dispatch(updateEmployee(body)).unwrap();
      notifySuccess(res.message, "اطلاعات کارمند ذخیره شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <p className="text-xs text-stone-500 dark:text-stone-400">
          نام کاربری: <span dir="ltr">{employee.username}</span> — نام کاربری
          قابل تغییر نیست.
        </p>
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
          name="password"
          label="رمز عبور جدید"
          requirement="optional"
          placeholder="خالی بگذارید تا تغییر نکند"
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
        </div>
        <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2">
          <CheckBoxField
            control={form.control}
            name="isActive"
            label="فعال (اجازهٔ ورود)"
          />
          <p className="text-xs text-stone-500 dark:text-stone-400">
            با غیرفعال‌کردن، نشست‌های فعال کارمند قطع می‌شود و دیگر نمی‌تواند
            وارد شود؛ سابقهٔ شیفت‌ها و سفارش‌ها حفظ می‌شود.
          </p>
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
          {form.formState.isSubmitting ? "در حال ذخیره..." : "ذخیره تغییرات"}
        </button>
      </div>
    </form>
  );
}
