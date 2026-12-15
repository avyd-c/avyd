"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  businessSchema,
  BusinessInput,
  BusinessValues,
  BusinessPayload,
  businessTypes,
  orderingMethodValues,
  orderingMethods,
  paymentMethodValues,
  paymentMethods,
  workingDaysOptions,
} from "../schemas";
import { methodsToForm, workingHoursToForm } from "../business-config";
import { basisPointsToPercent, percentToBasisPoints } from "../rates";
import { useEffect, useState } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  Building2,
  Calendar,
  Clock,
  CreditCard,
  Instagram,
  MapPin,
  Send,
  ShoppingBag,
  Type,
  Users,
  Globe,
  Map,
  Percent,
} from "lucide-react";
import {
  getUser,
  updateBusinessInfo,
} from "@/store/user/action";
import { getApiMessage, applyFieldErrors } from "@/libs/api-errors";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { MultiSelectInput } from "@/components/forms/fields/MultiSelectInput";
import { LocationInput } from "@/components/forms/fields/LocationInput";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { notifyError } from "@/libs/toast";

export function BusinessForm() {
  const { user, pending } = useAppSelector((state) => state.user);
  const dispatch = useAppDispatch();
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const form = useForm<BusinessInput, unknown, BusinessValues>({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      province: undefined,
      city: undefined,
      logo: undefined,
      businessName: undefined,
      businessType: undefined,
      seatingCapacity: undefined,
      workingDays: undefined,
      workingHours: {},
      ordering_methods: undefined,
      payment_methods: undefined,
      fullAddress: undefined,
      location: undefined,
      instagramHandle: undefined,
      telegramHandle: undefined,
      menuLanguages: ["fa"],
      serviceChargeRate: undefined,
      taxRate: undefined,
    },
    mode: "onChange",
  });

  useEffect(() => {
    if (user) {
      form.reset({
        province: user.province || undefined,
        city: user.city || undefined,
        businessName: user.businessName || undefined,
        businessType: user.businessType || undefined,
        seatingCapacity: user.seatingCapacity || undefined,
        workingDays: user.workingDays || undefined,
        // A stored range the DTO now rejects is dropped, never painted into
        // the form: saving it back would be a guaranteed 400.
        workingHours: workingHoursToForm(user.workingHours),
        ordering_methods: methodsToForm(
          user.ordering_methods,
          orderingMethodValues
        ),
        payment_methods: methodsToForm(
          user.payment_methods,
          paymentMethodValues
        ),
        fullAddress: user.fullAddress || undefined,
        location:
          user.location && user.location.length === 2
            ? user.location
            : undefined,
        instagramHandle: user.instagramHandle || undefined,
        telegramHandle: user.telegramHandle || undefined,
        menuLanguages: user.menuLanguages || ["fa"],
        // Stored basis points → the percent the control edits (#312). An
        // absent rate stays blank, which means "leave it unchanged".
        serviceChargeRate: basisPointsToPercent(user.serviceChargeRate),
        taxRate: basisPointsToPercent(user.taxRate),
      });
    }
  }, [user, form]);

  const onSubmit = async (data: BusinessValues) => {
    try {
      // The two rate controls are percent; the wire is basis points (#312).
      // A blank control converts to `undefined` and is dropped from the
      // multipart body, so the stored rate is never cleared by an empty box.
      const payload: BusinessPayload = {
        ...data,
        serviceChargeRate: percentToBasisPoints(data.serviceChargeRate),
        taxRate: percentToBasisPoints(data.taxRate),
      };
      const res = await dispatch(updateBusinessInfo(payload)).unwrap();
      setError(null);
      setSuccess(res.message);
      // The endpoint answers with `{ otpSent }` and no user, so the store keeps
      // the pre-save copy and the dashboard header keeps the old name and logo.
      dispatch(getUser());
    } catch (err) {
      setSuccess(null);
      setError(getApiMessage(err));
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  const isBusy = pending || form.formState.isSubmitting;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <InputField
        control={form.control}
        name="businessName"
        placeholder="مثلاً کافه رُز"
        label="نام کسب‌وکار"
        Icon={Building2}
      />
      <SelectInput
        options={businessTypes}
        control={form.control}
        name="businessType"
        placeholder="کافه / رستوران / ..."
        label="نوع کسب‌وکار"
        Icon={Type}
      />
      <NumericField
        control={form.control}
        name="seatingCapacity"
        placeholder="مثلاً ۴۰"
        label="ظرفیت پذیرش"
        Icon={Users}
      />
      <MultiSelectInput
        control={form.control}
        name="workingDays"
        label="روزهای کاری"
        placeholder="انتخاب روزهای کاری"
        options={workingDaysOptions}
        Icon={Calendar}
      />
      <div className="space-y-2">
        <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
          ساعت کاری
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {workingDaysOptions.map((day) => (
            <InputField
              key={day.value}
              control={form.control}
              name={`workingHours.${day.value}`}
              label={day.label}
              placeholder="09:00-18:00"
              // A clock range is a numeric code: the value stays LTR inside the
              // RTL form, exactly like the phone/OTP fields.
              dir="ltr"
              Icon={Clock}
            />
          ))}
        </div>
      </div>
      <MultiSelectInput
        control={form.control}
        name="ordering_methods"
        label="روش‌های سفارش"
        placeholder="انتخاب روش‌های سفارش"
        options={orderingMethods}
        Icon={ShoppingBag}
      />
      <MultiSelectInput
        control={form.control}
        name="payment_methods"
        label="روش‌های پرداخت"
        placeholder="انتخاب روش‌های پرداخت"
        options={paymentMethods}
        Icon={CreditCard}
      />
      {/*
        #312: the tenant rates behind the order receipt. The wire stores basis
        points; these controls are percent and the submit converts. A blank
        control sends nothing, so saving the rest of the form never clears a
        stored rate.
      */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <InputField
          control={form.control}
          name="serviceChargeRate"
          label="حق سرویس (درصد)"
          placeholder="مثلاً ۱۰"
          inputMode="decimal"
          dir="ltr"
          Icon={Percent}
        />
        <InputField
          control={form.control}
          name="taxRate"
          label="مالیات (درصد)"
          placeholder="مثلاً ۹"
          inputMode="decimal"
          dir="ltr"
          Icon={Percent}
        />
      </div>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        درصدها هنگام ذخیره به واحد پایه (basis point) تبدیل می‌شوند؛ فیلد خالی
        مقدار قبلی را تغییر نمی‌دهد.
      </p>
      <InputField
        control={form.control}
        name="province"
        placeholder="استان"
        label="استان"
        Icon={Map}
      />
      <InputField
        control={form.control}
        name="city"
        placeholder="شهر"
        label="شهر"
        Icon={Map}
      />
      <InputField
        control={form.control}
        name="fullAddress"
        placeholder="آدرس کامل کسب‌وکار"
        label="آدرس"
        Icon={MapPin}
      />
      <LocationInput
        control={form.control}
        name="location"
        label="موقعیت مکانی"
      />
      <FileUploadField
        control={form.control}
        name="logo"
        label="لوگو"
        allowGallery
        existingUrl={user?.logo}
      />
      <InputField
        control={form.control}
        name="instagramHandle"
        placeholder="@yourbusiness"
        label="اینستاگرام"
        Icon={Instagram}
      />
      <InputField
        control={form.control}
        name="telegramHandle"
        placeholder="@yourchannel"
        label="تلگرام"
        Icon={Send}
      />
      <MultiSelectInput
        control={form.control}
        name="menuLanguages"
        label="زبان‌های منو"
        placeholder="انتخاب زبان‌ها"
        options={[
          { value: "fa", label: "فارسی" },
          { value: "en", label: "انگلیسی" },
          { value: "ar", label: "عربی" },
        ]}
        Icon={Globe}
      />

      <div className="flex flex-wrap gap-3 pt-4">
        <Button type="submit" disabled={isBusy}>
          {isBusy ? "لطفا صبر کنید..." : "ذخیره تغییرات"}
        </Button>
        <Button type="button" variant="outline" onClick={() => form.reset()}>
          لغو
        </Button>
      </div>

      {success && <p className="text-green-600 text-sm">{success}</p>}
      {error && <p className="text-red-600 text-sm">{error}</p>}
    </form>
  );
}
