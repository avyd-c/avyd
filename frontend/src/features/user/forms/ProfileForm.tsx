"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { normalizePhoneDigits, profileSchema, ProfileValues } from "../schemas";
import { useEffect, useState } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { User, Mail, Phone } from "lucide-react";
import {
  getUser,
  updateProfileInfo,
  verifyEmail,
  verifyPhonenumber,
} from "@/store/user/action";
import { getApiMessage, applyFieldErrors } from "@/libs/api-errors";
import ValidationOtp from "./ValidationOtp";
import { notifyError, notifySuccess } from "@/libs/toast";

export function ProfileForm() {
  const { user, pending } = useAppSelector((state) => state.user);
  const dispatch = useAppDispatch();
  const [otpSend, setOtpSend] = useState({ email: false, phonenumber: false });
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: "",
      email: undefined,
      phonenumber: "",
    },
    // `onSubmit` left `isValid` unevaluated until a submit attempt, which is what
    // the save button used to read — it was gated on a resolver that had not run
    // yet. `onChange` is what `BusinessForm` uses.
    mode: "onChange",
  });

  useEffect(() => {
    if (user) {
      form.reset({
        name: user.name || "",
        email: user.email || undefined,
        phonenumber: user.phonenumber || "",
      });
    }
  }, [user, form]);

  const onSubmit = async (data: ProfileValues) => {
    try {
      const res = await dispatch(updateProfileInfo(data)).unwrap();
      const otpSent = res.data?.otpSent ?? { email: false, phonenumber: false };

      setOtpSend({ email: !!otpSent.email, phonenumber: !!otpSent.phonenumber });
      setError(null);
      setSuccess(res.message);

      // `POST /user/update` answers with `{ otpSent }` and no user, so nothing
      // in the store moves until something refetches it. A contact change is
      // deliberately *not* written yet — it lands after its OTP — so refetching
      // now would re-seed this form with the address the user just replaced,
      // and the OTP box would verify against the wrong one. It is refetched
      // once the code lands.
      if (!otpSent.email && !otpSent.phonenumber) dispatch(getUser());
    } catch (err) {
      setSuccess(null);
      setError(getApiMessage(err));
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  const handleEmailValidation = async (code: string) => {
    const email = form.getValues("email");
    if (email) {
      dispatch(verifyEmail({ email, otp: code }))
        .unwrap()
        .then((res) => {
          setOtpSend((prevState) => ({ ...prevState, email: false }));
          notifySuccess(res.message);
          dispatch(getUser());
        })
        .catch((err) => {
          notifyError(err);
        });
    }
  };

  const handlePhonenumberValidation = async (code: string) => {
    dispatch(
      verifyPhonenumber({
        // RHF keeps the raw field value; the resolver's transform only reaches
        // `onSubmit`, so fold digits here too before the verify request (#36).
        phonenumber: normalizePhoneDigits(form.getValues("phonenumber")),
        otp: code,
      })
    )
      .unwrap()
      .then((res) => {
        setOtpSend((prevState) => ({ ...prevState, phonenumber: false }));
        notifySuccess(res.message);
        dispatch(getUser());
      })
      .catch((err) => {
        notifyError(err);
      });
  };

  const isBusy = pending || form.formState.isSubmitting;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 w-full">
      <InputField
        control={form.control}
        name="name"
        placeholder="نام و نام خانوادگی"
        label="نام کامل"
        Icon={User}
      />
      <InputField
        control={form.control}
        name="email"
        type="email"
        placeholder="you@example.com"
        label="ایمیل"
        Icon={Mail}
      />
      {otpSend.email && <ValidationOtp onSend={handleEmailValidation} />}

      <InputField
        control={form.control}
        name="phonenumber"
        type="tel"
        placeholder="...0912"
        label="شماره تلفن"
        Icon={Phone}
      />
      {otpSend.phonenumber && (
        <ValidationOtp onSend={handlePhonenumberValidation} />
      )}
      {/* دکمه‌ها */}
      <div className="flex flex-wrap gap-3 pt-4">
        {/* `type="submit"` so Enter in any field submits the form, like every
            other form here. */}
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
