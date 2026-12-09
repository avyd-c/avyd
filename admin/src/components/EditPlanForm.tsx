import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "react-toastify";
import { AlignRight, Tag, Wallet } from "lucide-react";
import { InputField } from "@/components/forms/fields/InputField";
import { Button } from "@/components/Button";
import {
  updatePlanSchema,
  type Plan,
  type UpdatePlanInput,
  type UpdatePlanValues,
} from "@/schemas/plan";
import { usePlansStore } from "@/stores/plans-store";
import { formatNumber } from "@/libs/format";

interface EditPlanFormProps {
  plan: Plan;
  onClose: () => void;
}

/**
 * Edit form for the four writable plan fields. `key`, `sortOrder` and
 * `limits` are shown read-only in the strip at the top — they are not in
 * AdminUpdatePlanDto and the server rejects a body that carries them.
 * Rendered inside the page's `Modal`.
 */
export function EditPlanForm({ plan, onClose }: EditPlanFormProps) {
  const { updatePlan, pending } = usePlansStore();

  const form = useForm<UpdatePlanInput, unknown, UpdatePlanValues>({
    resolver: zodResolver(updatePlanSchema),
    defaultValues: {
      id: plan.id,
      name: plan.name,
      description: plan.description ?? "",
      price: plan.price,
      isActive: plan.isActive,
    },
    mode: "onChange",
  });

  const submitting = pending || form.formState.isSubmitting;

  const onSubmit = async (data: UpdatePlanValues) => {
    const message = await updatePlan(data);
    if (message) {
      toast.success(message);
      onClose();
    } else {
      toast.error(usePlansStore.getState().error ?? "ذخیره تغییرات ناموفق بود.");
    }
  };

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className="space-y-4 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-night-800 p-3 text-xs text-stone-600 dark:text-stone-300">
        <span>
          کلید پلن:{" "}
          <span dir="ltr" className="font-medium text-stone-800 dark:text-stone-100">
            {plan.key}
          </span>
        </span>
        <span>ترتیب نمایش: {formatNumber(plan.sortOrder)}</span>
        <span className="text-stone-500 dark:text-stone-400">غیرقابل ویرایش</span>
      </div>

      <InputField
        control={form.control}
        name="name"
        label="نام پلن"
        placeholder="مثلاً پلن پلاس"
        Icon={Tag}
        requirement="required"
      />

      <InputField
        control={form.control}
        name="description"
        label="توضیحات"
        placeholder="یک جمله کوتاه درباره پلن"
        Icon={AlignRight}
      />

      <InputField
        control={form.control}
        name="price"
        type="number"
        dir="ltr"
        inputMode="numeric"
        label="قیمت ماهانه (تومان)"
        placeholder="450000"
        Icon={Wallet}
        requirement="required"
      />
      <p className="-mt-2 text-xs text-stone-500 dark:text-stone-400">
        قیمت ۶ ماهه و سالانه به‌صورت خودکار از همین مبلغ، با ۱۰٪ و ۲۰٪ تخفیف
        محاسبه می‌شود و در فرم وارد نمی‌شود.
      </p>

      <Controller
        control={form.control}
        name="isActive"
        render={({ field }) => (
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <input
              id="plan-is-active"
              type="checkbox"
              checked={Boolean(field.value)}
              onChange={(e) => field.onChange(e.target.checked)}
              className="w-5 h-5 rounded border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 accent-ember-500 cursor-pointer"
            />
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
              این پلن فعال باشد
            </span>
          </label>
        )}
      />

      <div className="flex flex-wrap gap-3 pt-4">
        <Button type="submit" disabled={submitting}>
          {submitting ? "در حال ذخیره..." : "ذخیره تغییرات"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={submitting}
        >
          لغو
        </Button>
      </div>
    </form>
  );
}

export default EditPlanForm;
