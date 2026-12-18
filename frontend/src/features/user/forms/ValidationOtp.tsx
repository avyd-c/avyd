"use client";
import React, { useRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  validationOtpSchema,
  type ValidationOtpValues,
} from "../schemas";
import { otpDigits } from "@/libs/otp";

interface IProps {
  onSend: (otp: string) => void;
  /**
   * Mirrors the current code to the parent. These boxes are their own form, so
   * a parent form that submits alongside them (the forgot-password step) can
   * only see the code through this callback.
   */
  onChange?: (otp: string) => void;
}

const ValidationOtp: React.FC<IProps> = ({ onSend, onChange }) => {
  const {
    control: controlOtp,
    setValue: setOtpValue,
    getValues: getOtpValue,
    formState: { errors: otpErrors, isSubmitting: otpSubmitting },
  } = useForm<ValidationOtpValues>({
    resolver: zodResolver(validationOtpSchema),
    mode: "onChange",
    defaultValues: { otp: "" },
  });

  const otpRefs = useRef<HTMLInputElement[]>([]);
  const handleOtpKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) => {
    // These boxes are rendered INSIDE the profile <form>, so an unhandled Enter
    // triggers that form's implicit submission: it re-saves the profile and
    // resends the OTP, which invalidates the code the user is halfway through
    // typing. Stop the event before it reaches the form.
    if (e.key === "Enter") {
      e.preventDefault();
      return;
    }
    if (e.key === "Backspace") {
      const cur = getOtpValue().otp ?? "";
      if (!cur[index] && index > 0) {
        otpRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const fillOtp = (code: string) => {
    setOtpValue("otp", code, { shouldValidate: true, shouldDirty: true });
    onChange?.(code);
    otpRefs.current[Math.min(code.length, 5)]?.focus();
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    // Persian/Arabic digits and spaced pastes fold to the six ASCII digits the
    // backend compares against; a shorter paste falls through to the browser
    // default so its first digit still lands in the box.
    const pasted = otpDigits(e.clipboardData.getData("Text"), 6);
    if (pasted.length !== 6) return;
    e.preventDefault();
    fillOtp(pasted);
  };

  const handleOtpChange = (index: number, value: string) => {
    const digits = otpDigits(value, 6);
    if (value !== "" && digits === "") return;
    // Autofill puts the whole code in the first box; spread it.
    if (digits.length > 1) {
      fillOtp(digits);
      return;
    }
    const currentOtp = getOtpValue().otp ?? "";
    const arr = currentOtp.split("").slice(0, 6);
    while (arr.length < 6) arr.push("");
    arr[index] = digits;
    const newOtp = arr.join("").slice(0, 6);
    setOtpValue("otp", newOtp, { shouldValidate: true, shouldDirty: true });
    onChange?.(newOtp);

    if (digits && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div className="max-w-min mx-auto">
      <div>
        <Controller
          name="otp"
          control={controlOtp}
          render={({ field }) => {
            return (
              <>
                <div dir="ltr" className="flex justify-center gap-2 mb-4">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <input
                      key={idx}
                      id={`otp-${idx}`}
                      ref={(el) => {
                        if (el) otpRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="\d*"
                      maxLength={1}
                      autoComplete={idx === 0 ? "one-time-code" : "off"}
                      className="w-12 h-12 text-center text-xl font-semibold border rounded-lg dark:bg-neutral-800 bg-white dark:border-neutral-700 border-neutral-300 focus:outline-none focus:ring-2 focus:ring-ember-500 text-gray-800 dark:text-white"
                      value={field.value?.[idx] ?? ""}
                      onChange={(e) => {
                        // update via helper
                        handleOtpChange(idx, e.target.value);
                      }}
                      onKeyDown={(e) => handleOtpKeyDown(e, idx)}
                      onPaste={handleOtpPaste}
                      aria-label={`رقم ${idx + 1} از 6`}
                    />
                  ))}
                </div>
              </>
            );
          }}
        />

        <button
          disabled={
            otpSubmitting ||
            (getOtpValue().otp ? getOtpValue().otp.length !== 6 : true)
          }
          className="btn-primary mt-6"
          onClick={() => {
            onSend(getOtpValue().otp);
          }}
          type="button"
        >
          {otpSubmitting ? "در حال بررسی..." : "تأیید"}
        </button>
      </div>

      {otpErrors.otp && (
        <p className="text-red-500 text-sm text-center mb-2">
          {otpErrors.otp.message}
        </p>
      )}
    </div>
  );
};

export default ValidationOtp;
