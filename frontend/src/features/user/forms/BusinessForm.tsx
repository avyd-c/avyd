"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  businessSchema,
  BusinessInput,
  BusinessValues,
  businessTypes,
  workingDaysOptions,
} from "../schemas";
import { useEffect, useState } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  Building2,
  Calendar,
  Instagram,
  MapPin,
  Send,
  Type,
  Users,
  Globe,
  Map,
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
      fullAddress: undefined,
      location: undefined,
      instagramHandle: undefined,
      telegramHandle: undefined,
      menuLanguages: ["fa"],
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
        fullAddress: user.fullAddress || undefined,
        location:
          user.location && user.location.length === 2
            ? user.location
            : undefined,
        instagramHandle: user.instagramHandle || undefined,
        telegramHandle: user.telegramHandle || undefined,
        menuLanguages: user.menuLanguages || ["fa"],
      });
    }
  }, [user, form]);

  const onSubmit = async (data: BusinessValues) => {
    try {
      const res = await dispatch(updateBusinessInfo(data)).unwrap();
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
