"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Copy, MessageSquareWarning } from "lucide-react";
import {
  COMPLAINT_TYPES,
  type CreatePublicComplaintInput,
  type CreatePublicComplaintValues,
} from "../schemas";
import { createPublicComplaintSchema } from "../public-schema";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createPublicComplaint } from "@/store/complaint/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { usePublicStrings } from "@/features/i18n/public-strings-context";

export function ComplaintForm({ slug }: { slug: string }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.complaint.pending);
  const { strings: s, lang } = usePublicStrings();
  const [sent, setSent] = useState(false);
  const submittingRef = useRef(false);
  // Returned exactly once by POST /complaint/public/create (#296): there is no
  // recovery, so it is kept in local state only until the visitor starts over.
  const [lookupToken, setLookupToken] = useState<string | null>(null);

  // Rebuild when the menu language changes so validation errors follow the
  // labels (#122) instead of staying Persian on an English menu.
  const schema = useMemo(() => createPublicComplaintSchema(lang), [lang]);

  const form = useForm<
    CreatePublicComplaintInput,
    unknown,
    CreatePublicComplaintValues
  >({
    resolver: zodResolver(schema),
    defaultValues: {
      slug,
      type: "" as unknown as CreatePublicComplaintInput["type"],
      text: "",
      contact: "",
      orderId: "",
    },
    mode: "onChange",
  });

  const submitting = pending || form.formState.isSubmitting;

  const onSubmit = async (data: CreatePublicComplaintValues) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      const res = await dispatch(
        createPublicComplaint({
          ...data,
          slug,
          text: data.text.trim(),
          contact: data.contact?.trim() || "",
          orderId: data.orderId?.trim() || "",
        }),
      ).unwrap();
      notifySuccess(res.message, s.complaint_success_title);
      setLookupToken(res.data?.lookupToken ?? null);
      setSent(true);
      form.reset();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    } finally {
      submittingRef.current = false;
    }
  };

  const lookupUrl =
    lookupToken === null
      ? ""
      : typeof window !== "undefined"
        ? `${window.location.origin}/complaint/${lookupToken}?lang=${encodeURIComponent(lang)}`
        : `/complaint/${lookupToken}?lang=${encodeURIComponent(lang)}`;

  const copyLookupLink = async () => {
    if (!lookupUrl) return;
    try {
      await navigator.clipboard.writeText(lookupUrl);
      notifySuccess(s.complaint_lookup_link_copied);
    } catch {
      // Clipboard access needs a secure context; the URL is printed above so
      // the visitor can always select it by hand.
      notifyError(undefined, s.complaint_lookup_copy_failed);
    }
  };

  if (sent) {
    return (
      <div className="text-center space-y-4 py-4">
        <span className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/40 text-green-600 dark:text-green-300 flex items-center justify-center mx-auto">
          <CheckCircle2 size={32} />
        </span>
        <h2 className="text-lg font-bold text-gray-800 dark:text-white">
          {s.complaint_success_title}
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
          {s.complaint_success_body}
        </p>

        {lookupToken && (
          <div className="text-start rounded-xl border border-ember-200 dark:border-ember-500/30 bg-ember-50 dark:bg-ember-500/10 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-gray-800 dark:text-white">
              {s.complaint_lookup_token_title}
            </h3>
            <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
              {s.complaint_lookup_token_body}
            </p>
            <p
              dir="ltr"
              className="text-xs break-all rounded-lg bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 px-3 py-2 font-mono text-stone-800 dark:text-stone-100"
            >
              {lookupUrl}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={copyLookupLink}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-ember-500 text-white text-xs font-medium hover:bg-ember-600 transition motion-reduce:transition-none cursor-pointer"
              >
                <Copy size={14} />
                {s.complaint_copy_lookup_link}
              </button>
              <Link
                href={`/complaint/${lookupToken}?lang=${encodeURIComponent(lang)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none"
              >
                {s.complaint_open_lookup}
              </Link>
            </div>
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {s.complaint_lookup_token_warning}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setSent(false);
            setLookupToken(null);
          }}
          className="inline-flex items-center gap-2 px-5 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
        >
          {s.complaint_success_again}
        </button>
      </div>
    );
  }

  const typeOptions = COMPLAINT_TYPES.map((id) => ({
    value: id,
    label:
      id === "food_quality"
        ? s.complaint_type_food_quality
        : id === "service"
          ? s.complaint_type_service
          : id === "hygiene"
            ? s.complaint_type_hygiene
            : id === "delivery"
              ? s.complaint_type_delivery
              : s.complaint_type_other,
  }));

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <SelectInput
        control={form.control}
        name="type"
        label={s.complaint_type_label}
        requirement="required"
        placeholder={s.complaint_type_placeholder}
        options={typeOptions}
      />

      <div className="flex flex-col space-y-1">
        <label
          htmlFor="complaint-text"
          className="text-sm font-medium text-gray-700 dark:text-gray-300"
        >
          {s.complaint_text_label}
          <span className="text-red-500" aria-hidden="true">
            {" "}
            *
          </span>
        </label>
        <textarea
          id="complaint-text"
          {...form.register("text")}
          rows={5}
          maxLength={2000}
          placeholder={s.complaint_text_placeholder}
          className="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
        />
        {form.formState.errors.text && (
          <p className="text-red-500 text-sm">
            {form.formState.errors.text.message}
          </p>
        )}
        <p className="text-xs text-gray-400 dark:text-gray-500">
          {s.complaint_text_max}
        </p>
      </div>

      <InputField
        control={form.control}
        name="contact"
        label={s.complaint_contact_label}
        requirement="optional"
        placeholder={s.complaint_contact_placeholder}
      />

      <InputField
        control={form.control}
        name="orderId"
        label={s.complaint_order_id_label}
        requirement="optional"
        dir="ltr"
        inputMode="text"
        placeholder={s.complaint_order_id_placeholder}
      />

      {form.formState.errors.root && (
        <p className="text-red-500 text-sm">
          {form.formState.errors.root.message}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full px-5 py-2.5 rounded-xl bg-ember-500 text-white text-sm font-semibold hover:bg-ember-600 transition motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center gap-2"
      >
        <MessageSquareWarning size={16} />
        {submitting ? s.common_please_wait : s.complaint_submit}
      </button>

      <Link
        href={`/menu/${encodeURIComponent(slug)}`}
        className="block text-center text-sm text-stone-500 dark:text-stone-400 hover:text-ember-700 dark:hover:text-ember-200 transition motion-reduce:transition-none"
      >
        {s.common_back_to_menu}
      </Link>
    </form>
  );
}