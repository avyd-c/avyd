import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { Eye, EyeOff, Lock, Smartphone } from "lucide-react";
import { useAuthStore } from "@/stores/auth-store";
import { getErrorMessage } from "@/libs/api";

// Same wire rules as the backend loginDto: phonenumber /^09\d{9}$/,
// password NotEmpty. Messages are Persian, matching the dashboard language.
const loginSchema = z.object({
  phonenumber: z
    .string()
    .regex(/^09\d{9}$/, "شماره موبایل معتبر نیست (مثل 09123456789)"),
  password: z.string().min(1, "رمز عبور الزامی است"),
});

type LoginValues = z.infer<typeof loginSchema>;

/**
 * Admin login. Wire: POST /auth/login-with-password —
 * the backend sets both HttpOnly cookies and returns the admin user in
 * the envelope; JS never reads a token.
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, pending, login, fetchMe } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);

  const fromPath =
    (location.state as { from?: { pathname?: unknown } } | null)?.from
      ?.pathname;
  const redirectTo =
    typeof fromPath === "string" &&
    fromPath.startsWith("/") &&
    !fromPath.startsWith("//")
      ? fromPath
      : "/users";
  const [capsLock, setCapsLock] = useState(false);
  const {
    control,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<LoginValues, unknown, LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { phonenumber: "", password: "" },
  });

  // An admin who already has cookies and lands on /login goes straight in.
  useEffect(() => {
    if (!user) void fetchMe();
  }, [user, fetchMe]);

  if (user) return <Navigate to={redirectTo} replace />;

  const onSubmit = async (values: LoginValues) => {
    try {
      await login(values.phonenumber, values.password);
      toast.success("ورود موفقیت‌آمیز بود");
      navigate(redirectTo, { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="min-h-dvh grid place-items-center bg-sand-50 dark:bg-night-900 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-xl p-6 md:p-8">
        <div className="text-center mb-6">
          <span className="inline-grid place-items-center w-12 h-12 rounded-2xl bg-ember-500 text-white text-2xl font-extrabold shadow-sm mb-4">
            آ
          </span>
          <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
            پنل مدیریت آوید
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
            برای ورود شماره موبایل و رمز عبور خود را وارد کنید
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <Controller
            name="phonenumber"
            control={control}
            render={({ field, fieldState }) => (
              <div className="flex flex-col space-y-1">
                <label
                  htmlFor="phonenumber"
                  className="text-sm font-medium text-stone-700 dark:text-stone-200"
                >
                  شماره موبایل
                  <span className="text-red-500" aria-hidden="true">
                    {" "}
                    *
                  </span>
                </label>
                <div className="relative">
                  <Smartphone className="absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500 w-5 h-5 pointer-events-none" />
                  <input
                    {...field}
                    dir="ltr"
                    inputMode="tel"
                    id="phonenumber"
                    value={field.value ?? ""}
                    placeholder="09123456789"
                    aria-required="true"
                    className="input-style ps-10"
                  />
                </div>
                {fieldState.error && (
                  <p className="text-red-500 text-sm">
                    {fieldState.error.message}
                  </p>
                )}
              </div>
            )}
          />

          <Controller
            name="password"
            control={control}
            render={({ field, fieldState }) => (
              <div className="flex flex-col space-y-1">
                <label
                  htmlFor="password"
                  className="text-sm font-medium text-stone-700 dark:text-stone-200"
                >
                  رمز عبور
                  <span className="text-red-500" aria-hidden="true">
                    {" "}
                    *
                  </span>
                </label>
                <div className="relative">
                  <Lock className="absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500 w-5 h-5 pointer-events-none" />
                  <input
                    {...field}
                    dir="ltr"
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={field.value ?? ""}
                    aria-required="true"
                    onKeyDown={(e) => {
                      if (typeof e.getModifierState === "function")
                        setCapsLock(e.getModifierState("CapsLock"));
                    }}
                    onKeyUp={(e) => {
                      if (typeof e.getModifierState === "function")
                        setCapsLock(e.getModifierState("CapsLock"));
                    }}
                    onBlur={() => {
                      field.onBlur();
                      setCapsLock(false);
                    }}
                    className="input-style ps-10 pe-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "پنهان کردن رمز" : "نمایش رمز"}
                    className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 transition motion-reduce:transition-none"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {capsLock && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    CapsLock روشن است
                  </p>
                )}
                {fieldState.error && (
                  <p className="text-red-500 text-sm">
                    {fieldState.error.message}
                  </p>
                )}
              </div>
            )}
          />

          <button
            type="submit"
            disabled={isSubmitting || pending}
            className="btn-primary"
          >
            {isSubmitting || pending ? "در حال ورود..." : "ورود"}
          </button>
        </form>
      </div>
    </div>
  );
}
