"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { changePasswordSchema, ChangePasswordValues } from "../schemas";
import { useState } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { forgotPassword, sendOtp, setPassword } from "@/store/auth/action";
import { getApiMessage, applyFieldErrors } from "@/libs/api-errors";
import ValidationOtp from "./ValidationOtp";

export function ChangePasswordForm() {
  const [state, setState] = useState<"setPassword" | "forgotPassword">(
    "setPassword"
  );
  const setPasswordForm = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });
  const dispatch = useAppDispatch();
  const isPassword = useAppSelector((state) => state.user.user?.password);
  const phonenumber = useAppSelector(
    (state) => state.user.user?.phonenumber
  ) as string;

  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSetPassword = (data: ChangePasswordValues) => {
    dispatch(
      setPassword({
        password: data.currentPassword,
        newPassword: data.newPassword,
      })
    )
      .unwrap()
      .then((res) => {
        setError(null);
        setSuccess(res.message);
      })
      .catch((err) => {
        setSuccess(null);
        setError(getApiMessage(err, "خطایی رخ داد"));
        applyFieldErrors(err, setPasswordForm);
      });
  };

  const handleSendOtp = () => {
    dispatch(sendOtp({ phonenumber }))
      .unwrap()
      .then((res) => {
        setError(null);
        setSuccess(res.message);
        setState("forgotPassword");
      })
      .catch((err) => {
        setSuccess(null);
        setError(getApiMessage(err, "خطایی رخ داد"));
      });
  };

  const handleForgotPassword = (otp: string) => {
    dispatch(
      forgotPassword({
        phonenumber,
        otp,
        password: setPasswordForm.getValues("newPassword"),
      })
    )
      .unwrap()
      .then((res) => {
        setError(null);
        setSuccess(res.message);
      })
      .catch((err) => {
        setSuccess(null);
        setError(getApiMessage(err, "خطایی رخ داد"));
        applyFieldErrors(err, setPasswordForm);
      });
  };

  return state === "setPassword" ? (
    <form
      onSubmit={setPasswordForm.handleSubmit(handleSetPassword)}
      className="space-y-3 w-full"
    >
      {isPassword && (
        <InputField
          control={setPasswordForm.control}
          name="currentPassword"
          type="password"
          placeholder="رمز عبور فعلی"
          label="رمز عبور فعلی"
        />
      )}

      <InputField
        control={setPasswordForm.control}
        name="newPassword"
        type="password"
        placeholder="رمز عبور جدید"
      />
      <InputField
        control={setPasswordForm.control}
        name="confirmPassword"
        type="password"
        placeholder="تکرار رمز عبور جدید"
      />
      <div className="space-x-3">
        <Button type="submit">ذخیره تغییرات</Button>
        <Button type="button" variant="outline" onClick={handleSendOtp}>
          فراموشی رمزعبور
        </Button>
      </div>

      {success && <p className="text-green-600 text-sm">{success}</p>}
      {error && <p className="text-red-600 text-sm">{error}</p>}
    </form>
  ) : (
    <form
      onSubmit={setPasswordForm.handleSubmit(handleSetPassword)}
      className="space-y-3 w-full"
    >
      <InputField
        control={setPasswordForm.control}
        name="newPassword"
        type="password"
        placeholder="رمز عبور جدید"
      />
      <p>کد ارسال شده به {phonenumber} را وارد کنید</p>
      <ValidationOtp onSend={handleForgotPassword} />
      {success && <p className="text-green-600 text-sm">{success}</p>}
      {error && <p className="text-red-600 text-sm">{error}</p>}
    </form>
  );
}
