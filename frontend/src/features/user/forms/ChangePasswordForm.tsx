"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  changePasswordSchema,
  ChangePasswordValues,
  forgotPasswordSchema,
  ForgotPasswordValues,
} from "../schemas";
import { useRef, useState } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { forgotPassword, sendOtp, setPassword } from "@/store/auth/action";
import { getApiMessage, applyFieldErrors } from "@/libs/api-errors";
import ValidationOtp from "./ValidationOtp";
import {
  forgotPasswordFieldName,
  forgotPasswordSubmit,
  PasswordStep,
} from "../password-reset";

export function ChangePasswordForm() {
  const [state, setState] = useState<PasswordStep>("setPassword");
  // One form per visible step (#367). The OTP step renders only the new
  // password, so reusing the change-password form validated an invisible
  // `confirmPassword` and its submit dispatched the wrong request.
  const setPasswordForm = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });
  const forgotPasswordForm = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { newPassword: "" },
  });
  const dispatch = useAppDispatch();
  const isPassword = useAppSelector((state) => state.user.user?.password);
  const phonenumber = useAppSelector(
    (state) => state.user.user?.phonenumber
  ) as string;

  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The OTP boxes own their form; this is the only copy this form can read.
  const latestOtp = useRef("");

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

  const handleForgotPassword = (otp: string, newPassword: string) => {
    const decision = forgotPasswordSubmit(phonenumber, otp, newPassword);
    if (!decision.ready) {
      setSuccess(null);
      setError(decision.message);
      return;
    }
    dispatch(forgotPassword(decision.body))
      .unwrap()
      .then((res) => {
        setError(null);
        setSuccess(res.message);
      })
      .catch((err) => {
        setSuccess(null);
        setError(getApiMessage(err, "خطایی رخ داد"));
        // The DTO calls the new password `password`; this step renders
        // `newPassword`, so map before setting the field error (#367).
        applyFieldErrors(err, {
          setError: (
            name: string,
            options: Parameters<typeof forgotPasswordForm.setError>[1]
          ) =>
            forgotPasswordForm.setError(
              forgotPasswordFieldName(name) as Parameters<
                typeof forgotPasswordForm.setError
              >[0],
              options
            ),
        });
      });
  };

  const submitForgotPassword = forgotPasswordForm.handleSubmit((data) =>
    handleForgotPassword(latestOtp.current, data.newPassword)
  );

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
        label="رمز عبور جدید"
      />
      <InputField
        control={setPasswordForm.control}
        name="confirmPassword"
        type="password"
        placeholder="تکرار رمز عبور جدید"
        label="تکرار رمز عبور جدید"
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
    <form onSubmit={submitForgotPassword} className="space-y-3 w-full">
      <InputField
        control={forgotPasswordForm.control}
        name="newPassword"
        type="password"
        placeholder="رمز عبور جدید"
        label="رمز عبور جدید"
      />
      <p>کد ارسال شده به {phonenumber} را وارد کنید</p>
      <ValidationOtp
        onChange={(otp) => {
          latestOtp.current = otp;
        }}
        onSend={(otp) => {
          latestOtp.current = otp;
          submitForgotPassword();
        }}
      />
      {success && <p className="text-green-600 text-sm">{success}</p>}
      {error && <p className="text-red-600 text-sm">{error}</p>}
    </form>
  );
}
