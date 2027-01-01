"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { login, sendOtp, verifyOtp } from "@/store/auth/action";
import { toast } from "react-toastify";
import { checkPhone } from "@/store/user/action";
import { getApiMessage } from "@/libs/api-errors";
import { phoneSchema } from "@/features/auth/login-schema";
import { postLoginHref } from "@/features/auth/return-to";
import { latinDigits } from "@/libs/phone";
import { otpDigits } from "@/libs/otp";
import { otpBoxLabel, shouldSubmitOtpOnEnter } from "@/features/auth/login-a11y";

const LAST_ROLE_KEY = "avid_last_role";

function rememberOwnerRole() {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LAST_ROLE_KEY, "user");
    }
  } catch {
    // Private mode must never break the login.
  }
}

type LoginStep = "enter_phone" | "enter_password" | "enter_otp";

const passwordSchema = z.object({
  password: z.string().min(1, "رمز را وارد کنید"),
});

interface CheckPhoneResponse {
  exists: boolean;
  hasPassword: boolean;
}

export default function LoginPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const authPending = useAppSelector((s) => s.auth.pending);
  const isAuthenticated = useAppSelector((s) => s.auth.isAuthenticated);

  const [step, setStep] = useState<LoginStep>("enter_phone");
  const [serverFormError, setServerFormError] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [remainingTime, setRemainingTime] = useState(180);
  const [canResendOtp, setCanResendOtp] = useState(false);
  const timerRef = useRef<number | null>(null);
  const otpRefs = useRef<HTMLInputElement[]>([]);
  const otpSendInFlight = useRef(false);
  const [otpKey, setOtpKey] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register: registerPhone,
    handleSubmit: handleSubmitPhone,
    formState: { errors: phoneErrors, isSubmitting: phoneSubmitting },
    getValues: getPhoneValues,
    setValue: setPhoneValue,
  } = useForm({
    resolver: zodResolver(phoneSchema),
    defaultValues: { phone: "" },
  });

  const {
    register: registerPassword,
    handleSubmit: handleSubmitPassword,
    formState: { errors: passwordErrors, isSubmitting: passwordSubmitting },
  } = useForm({
    resolver: zodResolver(passwordSchema),
    defaultValues: { password: "" },
  });

  const {
    handleSubmit: handleSubmitOtp,
    setValue: setOtpValue,
    getValues: getOtpValue,
    control: controlOtp,
    formState: { isSubmitting: otpSubmitting },
  } = useForm({
    defaultValues: { otp: "" },
  });

  const phoneInput = registerPhone("phone");

  const fillOtp = (code: string) => {
    // The boxes are controlled by `field.value`, so setting the form value is
    // what fills them; only the focus needs the refs.
    setOtpValue("otp", code, { shouldValidate: true, shouldDirty: true });
    otpRefs.current[Math.min(code.length, 5)]?.focus();
  };

  const handleOtpChange = (index: number, value: string) => {
    const digits = otpDigits(value, 6);
    if (value !== "" && digits === "") return;
    // Autofill puts the whole code in the first box; spread it rather than
    // keeping only the first digit.
    if (digits.length > 1) {
      fillOtp(digits);
      return;
    }
    const currentOtp = getOtpValue().otp ?? "";
    const arr = currentOtp.split("").slice(0, 6);
    while (arr.length < 6) arr.push("");
    arr[index] = digits;
    setOtpValue("otp", arr.join("").slice(0, 6), {
      shouldValidate: true,
      shouldDirty: true,
    });
    if (digits && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) => {
    if (e.key === "Enter") {
      // Enter used to be swallowed unconditionally. Once all six digits are
      // present it must submit the OTP form; a partial code would only be
      // rejected by `onSubmitOtp`, so it keeps the box focused instead.
      e.preventDefault();
      if (shouldSubmitOtpOnEnter(getOtpValue().otp)) {
        e.currentTarget.form?.requestSubmit();
      }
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

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    // A Persian-keyboard or spaced paste («۱۲۳ ۴۵۶») folds to the six ASCII
    // digits the server compares against. A shorter paste is left to the
    // browser, so its first digit still lands in the box.
    const pasted = otpDigits(e.clipboardData.getData("Text"), 6);
    if (pasted.length !== 6) return;
    e.preventDefault();
    fillOtp(pasted);
  };

  useEffect(() => {
    if (step !== "enter_otp") {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    setCanResendOtp(false);
    setRemainingTime(180);

    if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    timerRef.current = window.setInterval(() => {
      setRemainingTime((prev) => {
        if (prev <= 1) {
          if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setCanResendOtp(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [step, otpKey]);

  useEffect(() => {
    if (step === "enter_otp") {
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    }
  }, [step, otpKey]);

  // An authenticated visitor never sees the login form: the marketing CTA
  // already points at the dashboard, so a stale bookmark or a back button
  // lands here only to be sent on. This effect also owns navigation after a
  // successful login/OTP, so the handlers below do not push a second time.
  // `next` (read from the URL, never `useSearchParams` - that would force a
  // Suspense boundary at build) returns the visitor to the page that sent
  // them here, e.g. `/pricing` after a guest clicked «انتخاب پلن».
  useEffect(() => {
    if (!isAuthenticated) return;
    const next = new URLSearchParams(window.location.search).get("next");
    router.replace(postLoginHref(next));
  }, [isAuthenticated, router]);

  const onSubmitPhone = async (data: { phone: string }) => {
    setServerFormError("");
    // The schema already folded `+98`/`0098`/Persian digits into `09…`; store
    // that form so the later OTP/password steps send the same number.
    const phone = data.phone;
    setPhoneValue("phone", phone);
    try {
      const res = await dispatch(
        checkPhone({ phonenumber: phone })
      ).unwrap();
      // `check-phone` answers `data: { exists, hasPassword }` inside the
      // envelope — reading the envelope itself yields `undefined` and would
      // always take the OTP path, making password login unreachable.
      const { exists, hasPassword } = (res as { data?: CheckPhoneResponse })
        .data ?? { exists: false, hasPassword: false };
      setHasPassword(exists && hasPassword);
      if (!exists || !hasPassword) {
        await dispatch(sendOtp({ phonenumber: phone })).unwrap();
        setStep("enter_otp");
        setOtpKey((k) => k + 1);
      } else {
        setStep("enter_password");
      }
    } catch (err) {
      setServerFormError(getApiMessage(err, "خطای ناشناخته"));
    }
  };

  const onSubmitPassword = async (data: { password: string }) => {
    setServerFormError("");
    const phone = getPhoneValues().phone;
    try {
      const res = await dispatch(
        login({ phonenumber: phone, password: data.password })
      ).unwrap();
      rememberOwnerRole();
      const envelope = res as { message?: string };
      toast.success(
        envelope?.message?.trim() ? envelope.message : "ورود با موفقیت انجام شد"
      );
    } catch (err) {
      setServerFormError(getApiMessage(err, "رمز عبور اشتباه است"));
    }
  };

  const onSubmitOtp = async () => {
    const phone = getPhoneValues().phone;
    const otp = getOtpValue().otp ?? "";
    if (otp.length !== 6) {
      setServerFormError("کد ۶ رقمی را وارد کنید");
      return;
    }
    try {
      const res = await dispatch(
        verifyOtp({ phonenumber: phone, code: otp })
      ).unwrap();
      rememberOwnerRole();
      const envelope = res as { message?: string };
      toast.success(
        envelope?.message?.trim() ? envelope.message : "ورود با موفقیت انجام شد"
      );
    } catch (err) {
      setServerFormError(getApiMessage(err, "کد تأیید نامعتبر است"));
    }
  };

  // A password owner may still prefer a one-time code: send it and take the
  // same OTP step a passwordless user lands on. `verifyOtp` accepts it for
  // existing users, so no backend change is needed.
  const handleSwitchToOtp = async () => {
    setServerFormError("");
    setSendingOtp(true);
    try {
      await dispatch(sendOtp({ phonenumber: getPhoneValues().phone })).unwrap();
      setStep("enter_otp");
      setOtpKey((k) => k + 1);
    } catch (err) {
      setServerFormError(getApiMessage(err, "ارسال کد ناموفق بود"));
    } finally {
      setSendingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (!canResendOtp || otpSendInFlight.current) return;
    otpSendInFlight.current = true;
    setSendingOtp(true);
    const phone = getPhoneValues().phone;
    try {
      await dispatch(sendOtp({ phonenumber: phone })).unwrap();
      setOtpValue("otp", "", { shouldValidate: true, shouldDirty: true });
      for (let i = 0; i < 6; i++) {
        if (otpRefs.current[i]) otpRefs.current[i].value = "";
      }
      setRemainingTime(180);
      setCanResendOtp(false);
      setOtpKey((k) => k + 1);
      toast.success("کد جدید ارسال شد");
    } catch (err) {
      setServerFormError(getApiMessage(err, "ارسال کد ناموفق بود"));
    } finally {
      otpSendInFlight.current = false;
      setSendingOtp(false);
    }
  };

  // Never paint the form for a live session; the effect above sends it on.
  if (isAuthenticated) return null;

  return (
    <main className="min-h-dvh grid place-items-center bg-sand-50 dark:bg-night-900 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-xl p-6 md:p-8">
        <div className="text-center mb-6">
          <Image
            src="/logo-128.png"
            alt="آوید"
            width={72}
            height={48}
            priority
            className="mx-auto mb-4"
          />
          <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
            ورود یا ثبت‌نام در آوید
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
            با شماره تلفن وارد شوید؛ شماره جدید با همان کد پیامکی ثبت‌نام می‌شود
          </p>
        </div>

        {serverFormError && (
          <p className="text-red-500 text-sm mb-4 text-center">{serverFormError}</p>
        )}

        {step === "enter_phone" && (
          <form onSubmit={handleSubmitPhone(onSubmitPhone)} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-phone"
                className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                شماره تلفن
              </label>
              <input
                {...phoneInput}
                id="login-phone"
                onChange={(event) => {
                  // Latin digits as they are typed, so a Persian keyboard never
                  // leaves «۰۹۱۲…» in a `tel` field (the wire folding is in
                  // `phoneSchema`). Same-length replacement, so the caret is
                  // restored; an active IME composition is left alone.
                  const input = event.target;
                  const composing = (event.nativeEvent as InputEvent)
                    .isComposing;
                  const latin = latinDigits(input.value);
                  if (!composing && latin !== input.value) {
                    const { selectionStart, selectionEnd } = input;
                    input.value = latin;
                    if (selectionStart !== null && selectionEnd !== null) {
                      input.setSelectionRange(selectionStart, selectionEnd);
                    }
                  }
                  phoneInput.onChange(event);
                }}
                type="tel"
                placeholder="09123456789"
                className="w-full px-4 py-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
                dir="ltr"
                aria-required="true"
                disabled={phoneSubmitting || authPending}
              />
              {phoneErrors.phone && (
                <p className="text-red-500 text-sm mt-1">{phoneErrors.phone.message}</p>
              )}
            </div>
            <button
              type="submit"
              disabled={phoneSubmitting || authPending}
              className="w-full bg-ember-500 hover:bg-ember-600 text-white font-semibold py-3 rounded-lg transition motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {phoneSubmitting ? "در حال بررسی..." : "ادامه"}
            </button>
          </form>
        )}

        {step === "enter_password" && (
          <form onSubmit={handleSubmitPassword(onSubmitPassword)} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                رمز عبور
              </label>
              <div className="relative">
                <input
                  {...registerPassword("password")}
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="رمز عبور"
                  className="w-full px-4 py-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 pe-10"
                  aria-required="true"
                  disabled={passwordSubmitting || authPending}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "پنهان کردن رمز" : "نمایش رمز"}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:text-stone-500 dark:hover:text-stone-300 transition-colors motion-reduce:transition-none"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {passwordErrors.password && (
                <p className="text-red-500 text-sm mt-1">{passwordErrors.password.message}</p>
              )}
            </div>
            <button
              type="submit"
              disabled={passwordSubmitting || authPending}
              className="w-full bg-ember-500 hover:bg-ember-600 text-white font-semibold py-3 rounded-lg transition motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {passwordSubmitting ? "در حال ورود..." : "ورود"}
            </button>
            <button
              type="button"
              onClick={handleSwitchToOtp}
              disabled={passwordSubmitting || sendingOtp || authPending}
              className="w-full text-sm text-stone-500 hover:text-ember-600 dark:text-stone-400 dark:hover:text-ember-400 transition-colors motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {sendingOtp ? "در حال ارسال کد..." : "ورود با کد یکبار مصرف"}
            </button>
          </form>
        )}

        {step === "enter_otp" && (
          <form onSubmit={handleSubmitOtp(onSubmitOtp)} className="space-y-4" noValidate>
            <Controller
              name="otp"
              control={controlOtp}
              render={({ field }) => (
                <>
                  <div
                    dir="ltr"
                    className="flex justify-center gap-1.5 sm:gap-2 mb-4"
                    role="group"
                    aria-label="کد تأیید"
                  >
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <input
                        key={i}
                        ref={(el) => {
                          if (el) otpRefs.current[i] = el;
                        }}
                        type="text"
                        maxLength={1}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete={i === 0 ? "one-time-code" : "off"}
                        aria-label={otpBoxLabel(i)}
                        aria-required="true"
                        className="min-w-0 flex-1 max-w-12 h-12 text-center text-xl font-semibold rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
                        value={field.value?.[i] ?? ""}
                        onChange={(e) => handleOtpChange(i, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(e, i)}
                        onPaste={handleOtpPaste}
                        disabled={otpSubmitting || authPending}
                      />
                    ))}
                  </div>
                  <div
                    className="w-full h-2 bg-stone-200 dark:bg-white/10 rounded-full overflow-hidden"
                    role="progressbar"
                    aria-valuenow={remainingTime}
                    aria-valuemin={0}
                    aria-valuemax={180}
                    aria-label="زمان باقی‌مانده کد تأیید"
                  >
                    <div
                      className="h-full bg-ember-500 transition-all duration-1000 motion-reduce:transition-none"
                      style={{ width: `${(remainingTime / 180) * 100}%` }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={
                      otpSubmitting ||
                      authPending ||
                      (field.value ? field.value.length !== 6 : true)
                    }
                    className="w-full bg-ember-500 hover:bg-ember-600 text-white font-semibold py-3 rounded-lg transition motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {otpSubmitting ? "در حال تأیید..." : "تأیید و ورود"}
                  </button>
                </>
              )}
            />
            <div className="flex justify-between text-sm">
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={!canResendOtp || otpSubmitting || sendingOtp}
                className="text-stone-500 hover:text-ember-600 dark:text-stone-400 dark:hover:text-ember-400 transition-colors motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {canResendOtp ? "ارسال مجدد کد" : `ارسال مجدد در ${remainingTime}s`}
              </button>
              <Link
                href="/login"
                onClick={() => setStep("enter_phone")}
                className="text-stone-500 hover:text-ember-600 dark:text-stone-400 dark:hover:text-ember-400 transition-colors motion-reduce:transition-none"
              >
                تغییر شماره تلفن
              </Link>
            </div>
            {hasPassword && (
              <button
                type="button"
                onClick={() => setStep("enter_password")}
                className="w-full text-center text-sm text-stone-500 hover:text-ember-600 dark:text-stone-400 dark:hover:text-ember-400 transition-colors motion-reduce:transition-none cursor-pointer"
              >
                ورود با رمز عبور
              </button>
            )}
          </form>
        )}

        <p className="mt-4 text-center text-sm text-stone-500 dark:text-stone-400">
          کارمند هستید؟{" "}
          <Link
            href="/employee/login"
            className="text-stone-700 hover:text-ember-600 dark:text-stone-200 dark:hover:text-ember-400 underline underline-offset-4 transition-colors motion-reduce:transition-none"
          >
            ورود کارمند
          </Link>
        </p>

        <p className="mt-2 text-center text-sm text-stone-500 dark:text-stone-400">
          <Link
            href="/help/getting-started#step-1"
            target="_blank"
            rel="noreferrer"
            className="text-stone-700 hover:text-ember-600 dark:text-stone-200 dark:hover:text-ember-400 underline underline-offset-4 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1"
          >
            راهنمای ورود
          </Link>
        </p>
      </div>
    </main>
  );
}
