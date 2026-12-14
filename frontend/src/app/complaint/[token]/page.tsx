"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageSquareWarning,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getPublicComplaint } from "@/store/complaint/action";
import { clearPublicComplaint } from "@/store/complaint/complaintSlice";
import { formatDateTimeFor } from "@/features/order/constants";
import { formatString } from "@/features/i18n/public-strings";
import {
  PublicStringsProvider,
  usePublicStrings,
} from "@/features/i18n/public-strings-context";
import {
  lookupFailureState,
  lookupTokenFromParam,
  publicComplaintView,
  type LookupFailure,
} from "@/features/complaint/public-view";
import type { ComplaintStatusValue } from "@/features/complaint/schemas";

/**
 * Public complaint lookup (#296) — the page behind the one-time link returned
 * by the submission form.
 *
 * It shows only what the customer supplied plus the owner's reply: status,
 * reply text and dates. No id, contact, slug, order reference or original text
 * ever leaves through `GET /complaint/public/:token`, and this page renders
 * exactly that payload.
 *
 * Hand-rolled `loading | ready | not-found | error` machine, like the other
 * public pages (there are no `loading.tsx` / `error.tsx` files).
 */
type PageState = "loading" | "ready" | LookupFailure;

/** Chip colour per status; unknown statuses keep the neutral info tone. */
const STATUS_CHIP: Record<ComplaintStatusValue, string> = {
  new: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  in_review:
    "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  resolved:
    "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  rejected: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
};

const STATUS_ICON: Record<ComplaintStatusValue, typeof Clock> = {
  new: MessageSquareWarning,
  in_review: Clock,
  resolved: CheckCircle2,
  rejected: XCircle,
};

function chipClasses(status: string): string {
  return (
    STATUS_CHIP[status as ComplaintStatusValue] ??
    "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300"
  );
}

function statusIcon(status: string) {
  return STATUS_ICON[status as ComplaintStatusValue] ?? MessageSquareWarning;
}

function ComplaintLookupContent({ token }: { token: string }) {
  const dispatch = useAppDispatch();
  const { lang, dir, strings: s } = usePublicStrings();
  const complaint = useAppSelector((state) => state.complaint.publicComplaint);
  const [pageState, setPageState] = useState<PageState>("loading");

  const load = useCallback(() => {
    if (!token) {
      setPageState("not-found");
      return;
    }
    setPageState("loading");
    dispatch(getPublicComplaint(token))
      .unwrap()
      .then(() => setPageState("ready"))
      // The public route rejects locally, so a bad link never logs anyone out.
      .catch((err) => setPageState(lookupFailureState(err)));
  }, [dispatch, token]);

  useEffect(() => {
    load();
  }, [load]);

  // The slice slot is shared, so it must not outlive this page: the next
  // visitor would otherwise see the previous complaint while the new token
  // loads.
  useEffect(
    () => () => {
      dispatch(clearPublicComplaint());
    },
    [dispatch],
  );

  const view = complaint ? publicComplaintView(lang, complaint) : null;
  const StatusIcon = statusIcon(complaint?.status ?? "new");

  return (
    <div
      dir={dir}
      className="min-h-dvh bg-sand-50 dark:bg-neutral-950 px-4 py-10"
    >
      <div className="w-full max-w-lg mx-auto rounded-2xl bg-sand-50 dark:bg-night-800 border border-ember-100 dark:border-white/10 shadow-lg p-6 sm:p-8 space-y-6">
        <header className="text-center space-y-2">
          <span className="w-14 h-14 rounded-full bg-ember-100 dark:bg-ember-700/40 text-ember-700 dark:text-ember-100 flex items-center justify-center mx-auto">
            <MessageSquareWarning size={24} />
          </span>
          <h1 className="text-xl font-bold text-gray-800 dark:text-white">
            {s.complaint_lookup_title}
          </h1>
        </header>

        {pageState === "loading" ? (
          <div
            aria-busy="true"
            aria-label={s.complaint_lookup_loading}
            className="space-y-3"
          >
            <div className="h-6 w-28 rounded-full bg-stone-200 dark:bg-white/10 animate-pulse motion-reduce:animate-none" />
            <div className="h-4 w-full rounded-full bg-stone-200 dark:bg-white/10 animate-pulse motion-reduce:animate-none" />
            <div className="h-4 w-2/3 rounded-full bg-stone-200 dark:bg-white/10 animate-pulse motion-reduce:animate-none" />
            <p className="text-xs text-center text-gray-500 dark:text-gray-400 pt-2">
              {s.complaint_lookup_loading}
            </p>
          </div>
        ) : pageState === "not-found" ? (
          <div className="text-center space-y-4 py-4">
            <span className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-300 flex items-center justify-center mx-auto">
              <XCircle size={32} />
            </span>
            <h2 className="text-lg font-bold text-gray-800 dark:text-white">
              {s.complaint_lookup_not_found_title}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
              {s.complaint_lookup_not_found_body}
            </p>
            <Link
              href="/"
              className="inline-flex items-center justify-center px-5 py-2 rounded-xl bg-ember-500 text-white text-sm hover:bg-ember-600 transition motion-reduce:transition-none"
            >
              {s.common_back_home}
            </Link>
          </div>
        ) : pageState === "error" || !view || !complaint ? (
          <div className="text-center space-y-4 py-4">
            <span className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-300 flex items-center justify-center mx-auto">
              <AlertTriangle size={32} />
            </span>
            <h2 className="text-lg font-bold text-gray-800 dark:text-white">
              {s.complaint_lookup_error_title}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
              {s.complaint_lookup_error_body}
            </p>
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-ember-500 text-white text-sm hover:bg-ember-600 transition motion-reduce:transition-none cursor-pointer"
            >
              <RefreshCw size={16} />
              {s.common_retry}
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {s.complaint_lookup_status}:
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${chipClasses(complaint.status)}`}
              >
                <StatusIcon size={14} />
                {view.statusLabel}
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400 ms-auto">
                {formatString(s.complaint_lookup_created_at, {
                  date: formatDateTimeFor(lang, view.createdAt),
                })}
              </span>
            </div>

            <section className="rounded-xl border border-ember-100 dark:border-white/10 bg-white/70 dark:bg-white/5 p-4 space-y-3">
              <h2 className="text-sm font-semibold text-gray-800 dark:text-white flex items-center gap-2">
                <Clock size={16} className="text-ember-600 dark:text-ember-200" />
                {s.complaint_lookup_reply_title}
              </h2>

              {view.hasReply ? (
                <>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-gray-700 dark:text-gray-300">
                    {view.replyText}
                  </p>
                  {view.repliedAt && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {formatString(s.complaint_lookup_replied_at, {
                        date: formatDateTimeFor(lang, view.repliedAt),
                      })}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {s.complaint_lookup_no_reply}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PublicComplaintLookupPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const token = lookupTokenFromParam(
    params.token as string | string[] | undefined,
  );
  const lang = searchParams.get("lang") ?? "fa";

  return (
    <PublicStringsProvider lang={lang}>
      <ComplaintLookupContent token={token} />
    </PublicStringsProvider>
  );
}
