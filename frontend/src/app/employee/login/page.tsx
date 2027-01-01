"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { employeeLogin } from "@/store/auth/action";
import { getApiMessage } from "@/libs/api-errors";
import { DASHBOARD_HREF } from "@/features/auth/cta";
import { toast } from "react-toastify";

const employeeLoginSchema = z.object({
  username: z.string().trim().min(1, "نام کاربری را وارد کنید"),
  password: z.string().min(1, "رمز را وارد کنید"),
});

type EmployeeLoginValues = z.infer<typeof employeeLoginSchema>;
type EmployeeLoginInput = z.input<typeof employeeLoginSchema>;

const LAST_ROLE_KEY = "avid_last_role";

/**
 * Employee login — the same Card/form/toast/error UX as the owner `/login`:
 * shared shell, `react-hook-form` + zod (Persian messages), show/hide
 * password, centered server error via `getApiMessage` (never a raw payload),
 * submit gated on `pending || isSubmitting` with «لطفا صبر کنید...», and a
 * redirect to `/dashboard` (the layout + `Auth` own the role routing).
 */
export default function EmployeeLoginPage() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const authPending = useAppSelector((s) => s.auth.pending);
  const isAuthenticated = useAppSelector((s) => s.auth.isAuthenticated);
  const [serverError, setServerError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EmployeeLoginInput, unknown, EmployeeLoginValues>({
    resolver: zodResolver(employeeLoginSchema),
    mode: "onChange",
    defaultValues: { username: "", password: "" },
  });

  const busy = authPending || isSubmitting;

  // Same rule as the owner login: an authenticated session never renders the
  // employee form and goes straight to the dashboard. This effect also owns
  // navigation after a successful login, so `onSubmit` does not push twice.
  useEffect(() => {
    if (isAuthenticated) router.replace(DASHBOARD_HREF);
  }, [isAuthenticated, router]);

  const onSubmit = async (data: EmployeeLoginValues) => {
    setServerError("");
    try {
      const res = await dispatch(
        employeeLogin({ username: data.username, password: data.password })
      ).unwrap();
      try {
        window.localStorage.setItem(LAST_ROLE_KEY, "employee");
      } catch {
        // Private mode must never break the login.
      }
      const envelope = res as { message?: string };
      toast.success(
        envelope?.message?.trim() ? envelope.message : "ورود با موفقیت انجام شد"
      );
    } catch (err) {
      setServerError(getApiMessage(err, "ورود ناموفق بود"));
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
            ورود کارمند
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
            با نام کاربری و رمز عبور خود وارد شوید
          </p>
        </div>

        {serverError && (
          <p className="text-red-500 text-sm mb-4 text-center">{serverError}</p>
        )}

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
          noValidate
        >
          <div>
            <label
              htmlFor="employee-username"
              className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              نام کاربری
            </label>
            <input
              id="employee-username"
              {...register("username")}
              type="text"
              placeholder="نام کاربری"
              aria-required="true"
              disabled={busy}
              className="w-full px-4 py-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
            />
            {errors.username && (
              <p className="text-red-500 text-sm mt-1">
                {errors.username.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="employee-password"
              className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              رمز عبور
            </label>
            <div className="relative">
              <input
                id="employee-password"
                {...register("password")}
                type={showPassword ? "text" : "password"}
                placeholder="رمز عبور"
                aria-required="true"
                disabled={busy}
                className="w-full px-4 py-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 pe-10"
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
            {errors.password && (
              <p className="text-red-500 text-sm mt-1">
                {errors.password.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full bg-ember-500 hover:bg-ember-600 text-white font-semibold py-3 rounded-lg transition motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {busy ? "لطفا صبر کنید..." : "ورود"}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-stone-500 dark:text-stone-400">
          مالک کسب‌وکار هستید؟{" "}
          <Link
            href="/login"
            className="text-stone-700 hover:text-ember-600 dark:text-stone-200 dark:hover:text-ember-400 underline underline-offset-4 transition-colors motion-reduce:transition-none"
          >
            ورود مالک
          </Link>
        </p>

        <p className="mt-2 text-center text-sm text-stone-500 dark:text-stone-400">
          <Link
            href="/help/staff"
            target="_blank"
            rel="noreferrer"
            className="text-stone-700 hover:text-ember-600 dark:text-stone-200 dark:hover:text-ember-400 underline underline-offset-4 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 rounded-full px-1"
          >
            راهنمای ورود و شروع شیفت
          </Link>
        </p>
      </div>
    </main>
  );
}
