import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as React from "react";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { User, Mail, Phone, Map, MapPin, Building2, Type, Users, Instagram, Send, Shield, Power } from "lucide-react";
import { Controller } from "react-hook-form";
import { InputField } from "@/components/forms/fields/InputField";
import { Badge } from "@/components/Badge";
import { activeTone, roleTone } from "@/libs/page-state";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { MultiSelectInput } from "@/components/forms/fields/MultiSelectInput";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import {
  fieldAria,
  fieldErrorId,
} from "@/components/forms/fields/field-a11y";
import { Button } from "@/components/Button";
import {
  businessTypes,
  editUserSchema,
  editUserInput,
  editUserValues,
  menuLanguageOptions,
  workingDaysOptions,
  orderingMethods,
  paymentMethods,
  roleLabel,
} from "@/schemas/user";
import { api, getErrorMessage, getHttpStatus } from "@/libs/api";
import {
  deactivationReasonError,
  reasonForActiveChange,
} from "@/libs/deactivation-reason";
import { buildImageUrl } from "@/libs/image-url";
import { objectToFormData } from "@/libs/form-data";
import type { ApiEnvelope } from "@/libs/api";
import {
  type AdminUserDetail,
  buildUserUpdateBody,
  joinWorkingHours,
  sanitizeWorkingHours,
  splitWorkingHours,
  userDetailFromEnvelope,
  valuesFromUser,
} from "@/libs/user-detail";
import { usePlansStore } from "@/stores/plans-store";
import { DatePicker } from "zaman";

function toDate(value: unknown): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function toNoonISO(day: Date): string {
  const atNoon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return atNoon.toISOString();
}

export function EditUserForm() {
  const { id } = useParams();
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locale, setLocale] = useState<"fa" | "en">("fa");
  // Half-filled day rows live here until both times are set, so picking a start
  // time does not immediately reset the row.
  const [hourDrafts, setHourDrafts] = useState<
    Record<string, { start: string; end: string }>
  >({});
  const plans = usePlansStore((s) => s.plans);
  const fetchPlans = usePlansStore((s) => s.fetchPlans);

  const form = useForm<editUserInput, unknown, editUserValues>({
    resolver: zodResolver(editUserSchema),
    defaultValues: {
      name: "",
      email: undefined,
      phonenumber: "",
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
      role: "user",
      isActive: true,
      reason: undefined,
      currentPlan: undefined,
      subscriptionStartDate: undefined,
      subscriptionEndDate: undefined,
    },
    mode: "onChange",
  });

  React.useEffect(() => {
    void fetchPlans();
  }, [fetchPlans]);

  React.useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setUser(null);
    setNotFound(false);
    setError(null);
    api
      .get<ApiEnvelope<{ user: AdminUserDetail }>>(`/admin/user/${id}`)
      .then((res) => {
        if (cancelled) return;
        const data = userDetailFromEnvelope(res.data);
        setUser(data);
        setHourDrafts({});
        form.reset(valuesFromUser(data));
      })
      .catch((err) => {
        if (cancelled) return;
        if (getHttpStatus(err) === 404) setNotFound(true);
        else setError(getErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, form, reloadToken]);

  const onSubmit = async (data: editUserValues) => {
    if (!id || !user) return;
    const wasActive = user.isActive !== false;
    const nextActive = data.isActive !== false;
    const deactivating = wasActive && !nextActive;

    // Required only on active -> inactive; the schema cannot see the original
    // isActive, so the transition check lives here (issue #218).
    if (deactivating) {
      const reasonError = deactivationReasonError(data.reason);
      if (reasonError) {
        form.setError("reason", { type: "manual", message: reasonError });
        return;
      }
    }

    setError(null);
    setSuccess(null);
    try {
      // `role`/`isActive` travel only when they changed: the backend revokes
      // every session on either, so re-sending them logs the user out even
      // when the admin only edited the profile (#358).
      const payload = buildUserUpdateBody(user, data);
      const reason = reasonForActiveChange(wasActive, nextActive, data.reason);
      if (reason) payload.reason = reason;
      else delete payload.reason;
      // A legacy stored workingHours value would 400 the whole save on the
      // backend's strict workingHours DTO, so only well-formed days travel.
      const workingHours = sanitizeWorkingHours(payload.workingHours);
      if (workingHours) payload.workingHours = workingHours;
      else if (Object.keys(user.workingHours ?? {}).length > 0)
        // Every day was cleared: one blank day makes the DTO transform and
        // rewrite the column, instead of the old JSON surviving the save.
        payload.workingHours = { sat: "" };
      else delete payload.workingHours;
      const formData = objectToFormData(payload);
      // The update response carries the saved row (the same `{ user }` shape
      // as the detail read), so it replaces the local original. Keeping the
      // pre-save user here made the next diff compare against stale state:
      // a reactivation was dropped and an already-saved role was resent,
      // revoking sessions for nothing (#497).
      const res = await api.post<ApiEnvelope<{ user: AdminUserDetail }>>(
        `/admin/user/${id}`,
        formData,
      );
      const saved = userDetailFromEnvelope(res.data);
      setUser(saved);
      setHourDrafts({});
      form.reset(valuesFromUser(saved));
      setSuccess(res.data?.message ?? "ذخیره شد");
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  if (loading) {
    return <p className="text-sm text-stone-500 dark:text-stone-400">در حال دریافت...</p>;
  }
  if (notFound) {
    return <p className="text-sm text-red-500">کاربر یافت نشد.</p>;
  }

  if (!user) {
    return (
      <div className="space-y-3">
        {error && <p className="text-sm text-red-500">{error}</p>}
        <Button type="button" onClick={() => setReloadToken((t) => t + 1)}>
          تلاش دوباره
        </Button>
      </div>
    );
  }

  const planOptions = plans.map((p) => ({ value: p.id, label: `${p.name} (${p.key})` }));

  const roleValue = form.watch("role");
  const wasActive = user.isActive !== false;
  const isActiveValue = form.watch("isActive");

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 sm:p-6">
        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-4">
          اطلاعات پروفایل
        </h3>
        <div className="space-y-4">
        <InputField control={form.control} name="name" label="نام کامل" placeholder="نام و نام خانوادگی" Icon={User} requirement="required" />
        <InputField control={form.control} name="email" type="email" label="ایمیل" placeholder="you@example.com" Icon={Mail} />
        <InputField control={form.control} name="phonenumber" type="tel" label="شماره تلفن" placeholder="...0912" Icon={Phone} />
        <InputField control={form.control} name="province" label="استان" placeholder="استان" Icon={Map} />
        <InputField control={form.control} name="city" label="شهر" placeholder="شهر" Icon={Map} />
        <InputField control={form.control} name="businessName" label="نام کسب‌وکار" placeholder="مثلاً کافه رُز" Icon={Building2} />
        <SelectInput control={form.control} name="businessType" label="نوع کسب‌وکار" placeholder="کافه / رستوران / ..." options={businessTypes} Icon={Type} />
        <InputField control={form.control} name="seatingCapacity" type="number" label="ظرفیت پذیرش" placeholder="مثلاً ۴۰" Icon={Users} />
        <InputField control={form.control} name="fullAddress" label="آدرس" placeholder="آدرس کامل کسب‌وکار" Icon={MapPin} />
        <InputField control={form.control} name="instagramHandle" label="اینستاگرام" placeholder="@yourbusiness" Icon={Instagram} />
        <InputField control={form.control} name="telegramHandle" label="تلگرام" placeholder="@yourchannel" Icon={Send} />
        <MultiSelectInput control={form.control} name="workingDays" label="روزهای کاری" placeholder="انتخاب روزها" options={workingDaysOptions} />
        <Controller
          control={form.control}
          name="workingHours"
          render={({ field, fieldState }) => {
            const hours: Record<string, string> = field.value ?? {};
            const dayValue = (day: string) =>
              hourDrafts[day] ?? splitWorkingHours(hours[day]);
            const timeInputClass = `w-32 rounded-xl border bg-white dark:bg-night-800 px-3 py-2 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
              fieldState.error
                ? "border-red-500"
                : "border-stone-300 dark:border-white/10"
            }`;
            const setDay = (
              day: string,
              part: "start" | "end",
              value: string,
            ) => {
              const current = dayValue(day);
              const next = {
                start: part === "start" ? value : current.start,
                end: part === "end" ? value : current.end,
              };
              const range = joinWorkingHours(next.start, next.end);
              const nextHours: Record<string, string> = { ...hours };
              if (range) nextHours[day] = range;
              else delete nextHours[day];
              field.onChange(
                Object.keys(nextHours).length > 0 ? nextHours : undefined,
              );
              setHourDrafts((drafts) => {
                const rest = { ...drafts };
                if (range) delete rest[day];
                else rest[day] = next;
                return rest;
              });
            };

            return (
              <div className="space-y-2">
                <span
                  id="working-hours-label"
                  className="text-sm font-medium text-stone-700 dark:text-stone-200"
                >
                  ساعت کاری
                  <span className="text-xs font-normal text-stone-400 dark:text-stone-500">
                    {" "}
                    (اختیاری)
                  </span>
                </span>
                <div
                  role="group"
                  aria-labelledby="working-hours-label"
                  className="space-y-2"
                >
                  {workingDaysOptions.map((day) => {
                    const { start, end } = dayValue(day.value);
                    return (
                      <div
                        key={day.value}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <span className="w-16 shrink-0 text-sm text-stone-700 dark:text-stone-200">
                          {day.label}
                        </span>
                        <input
                          type="time"
                          dir="ltr"
                          value={start}
                          onChange={(e) =>
                            setDay(day.value, "start", e.target.value)
                          }
                          aria-label={`ساعت شروع ${day.label}`}
                          className={timeInputClass}
                        />
                        <span className="text-xs text-stone-400 dark:text-stone-500">
                          تا
                        </span>
                        <input
                          type="time"
                          dir="ltr"
                          value={end}
                          onChange={(e) =>
                            setDay(day.value, "end", e.target.value)
                          }
                          aria-label={`ساعت پایان ${day.label}`}
                          className={timeInputClass}
                        />
                      </div>
                    );
                  })}
                </div>
                {fieldState.error && (
                  <p className="text-red-500 text-sm">
                    {fieldState.error.message ?? "ساعت کاری معتبر نیست"}
                  </p>
                )}
              </div>
            );
          }}
        />
        <MultiSelectInput control={form.control} name="menuLanguages" label="زبان‌های منو" placeholder="انتخاب زبان‌ها" options={menuLanguageOptions} />
        <MultiSelectInput control={form.control} name="ordering_methods" label="روش‌های سفارش" placeholder="انتخاب روش‌ها" options={orderingMethods} />
        <MultiSelectInput control={form.control} name="payment_methods" label="روش‌های پرداخت" placeholder="انتخاب روش‌ها" options={paymentMethods} />
        <InputField control={form.control} name="business_license_number" label="شماره پروانه" placeholder="..." Icon={Building2} />
        <InputField control={form.control} name="tax_id" label="شناسه مالیاتی" placeholder="..." Icon={Building2} />

        <div className="space-y-1">
          <label htmlFor="edit-user-established-date" className="text-sm font-medium text-stone-700 dark:text-stone-200">تاریخ تأسیس</label>
          <div className="flex items-center justify-between gap-2 mb-1">
            <button type="button" onClick={() => setLocale((v) => (v === "fa" ? "en" : "fa"))} className="text-xs px-2 py-1 rounded-xl border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition-colors motion-reduce:transition-none">
              {locale === "fa" ? "شمسی" : "میلادی"}
            </button>
          </div>
          <Controller
            control={form.control}
            name="established_date"
            render={({ field }) => (
              <DatePicker
                key={`${field.value ? String(field.value) : "empty"}-${locale}`}
                locale={locale}
                direction={locale === "fa" ? "rtl" : "ltr"}
                round="x2"
                accentColor="#f97316"
                defaultValue={toDate(field.value)}
                onChange={(e) => field.onChange(toNoonISO(e.value))}
                inputClass="w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
                inputAttributes={{ id: "edit-user-established-date", placeholder: "انتخاب تاریخ", "aria-label": "تاریخ تأسیس" }}
              />
            )}
          />
        </div>

        <FileUploadField
          control={form.control}
          name="logo"
          label="لوگو"
          existingUrl={user?.logo ? buildImageUrl(user.logo) : undefined}
        />
        </div>
      </section>

      <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 sm:p-6">
        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-4">
          نقش و وضعیت
        </h3>
        <div className="space-y-4">
        <div className="space-y-1">
          <SelectInput
            control={form.control}
            name="role"
            label="نقش"
            placeholder="نقش کاربر"
            options={[
              { value: "user", label: "کاربر" },
              { value: "admin", label: "ادمین" },
            ]}
            Icon={Shield}
          />
          <div className="flex items-center gap-2">
            <span className="text-xs text-stone-500 dark:text-stone-400">نقش فعلی:</span>
            <Badge tone={roleTone(roleValue ?? "user")}>
              {roleLabel(roleValue ?? "user")}
            </Badge>
          </div>
        </div>

        <Controller
          control={form.control}
          name="isActive"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(field.value)}
                  onChange={(e) => {
                    field.onChange(e.target.checked);
                    // A hidden reason must not keep blocking submit with a
                    // stale max-length error after the user re-checks active.
                    if (e.target.checked) {
                      form.setValue("reason", undefined);
                      form.clearErrors("reason");
                    }
                  }}
                  className="w-5 h-5 accent-ember-500"
                />
                <span className="text-sm font-medium text-stone-700 dark:text-stone-200">کاربر فعال باشد</span>
              </label>
              <Badge tone={activeTone(field.value !== false)}>
                {field.value !== false ? "فعال" : "غیرفعال"}
              </Badge>
            </div>
          )}
        />

        {wasActive && isActiveValue === false && (
          <Controller
            control={form.control}
            name="reason"
            render={({ field, fieldState }) => (
              <div className="space-y-1">
                <label
                  htmlFor="edit-user-reason"
                  className="text-sm font-medium text-stone-700 dark:text-stone-200"
                >
                  دلیل غیرفعال‌سازی
                  <span className="text-red-500" aria-hidden="true">
                    {" "}
                    *
                  </span>
                </label>
                <textarea
                  id="edit-user-reason"
                  aria-required="true"
                  aria-invalid={fieldState.error ? true : undefined}
                  rows={3}
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value)}
                  onBlur={field.onBlur}
                  ref={field.ref}
                  placeholder="دلیل غیرفعال‌سازی حساب را بنویسید"
                  className={`w-full py-2 px-3 rounded-xl border bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                    fieldState.error
                      ? "border-red-500"
                      : "border-stone-300 dark:border-white/10"
                  }`}
                />
                {fieldState.error && (
                  <p className="text-red-500 text-sm">
                    {fieldState.error.message}
                  </p>
                )}
              </div>
            )}
          />
        )}
        </div>
      </section>

      <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 sm:p-6">
        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-4">
          اشتراک
        </h3>
        <div className="space-y-4">
        <SelectInput
          control={form.control}
          name="currentPlan"
          label="پلن اشتراک"
          placeholder="انتخاب پلن"
          options={planOptions}
          Icon={Power}
        />

        <div className="space-y-1">
          <label htmlFor="edit-user-subscription-start-date" className="text-sm font-medium text-stone-700 dark:text-stone-200">تاریخ شروع اشتراک</label>
          <Controller
            control={form.control}
            name="subscriptionStartDate"
            render={({ field, fieldState }) => (
              <>
                <DatePicker
                  key={`${field.value ? String(field.value) : "empty"}-${locale}`}
                  locale={locale}
                  direction={locale === "fa" ? "rtl" : "ltr"}
                  round="x2"
                  accentColor="#f97316"
                  defaultValue={toDate(field.value)}
                  onChange={(e) => field.onChange(toNoonISO(e.value))}
                  inputClass="w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
                  inputAttributes={{ id: "edit-user-subscription-start-date", placeholder: "انتخاب تاریخ", "aria-label": "تاریخ شروع اشتراک", ...fieldAria({ controlId: "edit-user-subscription-start-date", hasError: Boolean(fieldState.error) }) }}
                />
                {fieldState.error && <p id={fieldErrorId("edit-user-subscription-start-date")} className="text-red-500 text-sm">{fieldState.error.message}</p>}
              </>
            )}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="edit-user-subscription-end-date" className="text-sm font-medium text-stone-700 dark:text-stone-200">تاریخ پایان اشتراک</label>
          <Controller
            control={form.control}
            name="subscriptionEndDate"
            render={({ field, fieldState }) => (
              <>
                <DatePicker
                  key={`${field.value ? String(field.value) : "empty"}-${locale}`}
                  locale={locale}
                  direction={locale === "fa" ? "rtl" : "ltr"}
                  round="x2"
                  accentColor="#f97316"
                  defaultValue={toDate(field.value)}
                  onChange={(e) => field.onChange(toNoonISO(e.value))}
                  inputClass="w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
                  inputAttributes={{ id: "edit-user-subscription-end-date", placeholder: "انتخاب تاریخ", "aria-label": "تاریخ پایان اشتراک", ...fieldAria({ controlId: "edit-user-subscription-end-date", hasError: Boolean(fieldState.error) }) }}
                />
                {fieldState.error && <p id={fieldErrorId("edit-user-subscription-end-date")} className="text-red-500 text-sm">{fieldState.error.message}</p>}
              </>
            )}
          />
        </div>

        </div>
      </section>

      <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 sm:p-6">
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "در حال ذخیره..." : "ذخیره تغییرات"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              // Restore the loaded user instead of emptying the form.
              setHourDrafts({});
              if (user) form.reset(valuesFromUser(user));
            }}
          >
            لغو
          </Button>
        </div>

        {success && <p className="mt-3 text-sm text-green-700 dark:text-green-300">{success}</p>}
        {error && <p className="mt-3 text-red-500 text-sm">{error}</p>}
      </section>
    </form>
  );
}

export default EditUserForm;
