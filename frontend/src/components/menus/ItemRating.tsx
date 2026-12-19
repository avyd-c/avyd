"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Star } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createItemRating, fetchItemRatings } from "@/store/rating/action";
import {
  createRatingFormSchema,
  getOrCreateDeviceId,
  type RatingFormInput,
  type RatingFormValues,
} from "@/features/rating/schemas";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { formatString } from "@/features/i18n/public-strings";
import { formatNumberFor } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { cn } from "@/libs/utils";

/**
 * Public per-item rating widget, mounted on the item cards of all three menu
 * themes.
 *
 * Reads its aggregate (`average` / `count`) from the rating slice and posts
 * through `createItemRating` with the browser's stable `deviceId` — no login
 * exists on the storefront, so `(itemId, deviceId)` is the upsert key. Every
 * visible string comes from `usePublicStrings()`, numbers through
 * `formatNumberFor`, and `dir` from the same hook: nothing here hardcodes a
 * language or a direction. The star row follows `dir`, so value 1 sits at the
 * reading start in every locale.
 */
function ItemRating({ itemId }: { itemId: string }) {
  const dispatch = useAppDispatch();
  const { lang, dir, strings: s } = usePublicStrings();
  const { pending } = useAppSelector((state) => state.rating);
  const aggregate = useAppSelector(
    (state) => state.rating.byItemId[itemId]
  );
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [hover, setHover] = useState<number | null>(null);

  // Rebuilt when the language resolves, so a form that was already validated
  // shows the right language's messages on the next keystroke.
  const schema = useMemo(() => createRatingFormSchema(s), [s]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RatingFormInput, unknown, RatingFormValues>({
    resolver: zodResolver(schema),
    mode: "onChange",
    defaultValues: { stars: 0, comment: "" },
  });

  const stars = watch("stars");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatus("loading");
    dispatch(fetchItemRatings(itemId))
      .unwrap()
      .then(() => {
        if (!cancelled) setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [dispatch, itemId, open]);

  const retry = () => {
    setStatus("loading");
    dispatch(fetchItemRatings(itemId))
      .unwrap()
      .then(() => setStatus("ready"))
      .catch(() => {
        setStatus("error");
        notifyError(s.rating_load_failed_toast);
      });
  };

  const submit = handleSubmit(async (values) => {
    // The schema already rejects out-of-range stars; this guards the
    // dispatch itself so no path can send an invalid score.
    if (values.stars < 1 || values.stars > 5) return;
    const deviceId = getOrCreateDeviceId();
    if (!deviceId) {
      notifyError(s.rating_failed_toast);
      return;
    }
    try {
      const res = await dispatch(
        createItemRating({
          itemId,
          deviceId,
          stars: values.stars,
          comment: values.comment?.trim() || undefined,
        })
      ).unwrap();
      notifySuccess(
        (res as { message?: string })?.message,
        s.rating_saved_toast
      );
      // An upsert moves the average without necessarily moving the count,
      // so the aggregate is re-read rather than patched locally.
      dispatch(fetchItemRatings(itemId));
    } catch (err) {
      notifyError(err, s.rating_failed_toast);
    }
  });

  const starsNumber = Number(stars);
  const shown = hover ?? (Number.isFinite(starsNumber) ? starsNumber : 0);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex items-center gap-1 text-xs text-stone-600 dark:text-stone-300 cursor-pointer"
      >
        <Star size={14} className="text-amber-400" />
        {s.rating_your_rating}
      </button>
    );
  }

  return (
    <div
      dir={dir}
      className="mt-2 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50/60 dark:bg-white/5 p-3 space-y-2"
    >
      {status === "loading" && (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          {s.rating_loading}
        </p>
      )}
      {status === "error" && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-xs text-red-500">{s.rating_load_failed_toast}</p>
          <button
            type="button"
            onClick={retry}
            className="px-3 py-1 rounded-lg text-xs border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition cursor-pointer"
          >
            {s.common_retry}
          </button>
        </div>
      )}
      {status === "ready" && (
        <p className="flex items-center gap-1 text-xs text-stone-600 dark:text-stone-300">
          <Star size={14} className="text-amber-400" fill="currentColor" />
          {aggregate && aggregate.count > 0
            ? formatString(s.rating_summary, {
                average: formatNumberFor(
                  lang,
                  Math.round(aggregate.average * 10) / 10
                ),
                count: formatNumberFor(lang, aggregate.count),
              })
            : s.rating_no_ratings}
        </p>
      )}

      <form onSubmit={submit} className="space-y-2">
        <div>
          <p className="text-xs font-medium text-stone-700 dark:text-stone-200">
            {s.rating_your_rating}
          </p>
          <div
            role="radiogroup"
            aria-label={s.rating_your_rating}
            className="flex items-center gap-1 mt-1"
            onMouseLeave={() => setHover(null)}
          >
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={starsNumber === value}
                aria-label={formatString(s.rating_star_option, {
                  stars: formatNumberFor(lang, value),
                })}
                onClick={() =>
                  setValue("stars", value, { shouldValidate: true })
                }
                onMouseEnter={() => setHover(value)}
                onFocus={() => setHover(value)}
                onBlur={() => setHover(null)}
                className="p-1 rounded-lg transition cursor-pointer focus:ring-2 focus:ring-ember-500 focus:outline-none motion-reduce:transform-none active:scale-95"
              >
                <Star
                  size={18}
                  className={cn(
                    "transition",
                    value <= shown
                      ? "text-amber-400"
                      : "text-stone-300 dark:text-stone-600"
                  )}
                  fill="currentColor"
                />
              </button>
            ))}
          </div>
          {errors.stars && (
            <p className="text-red-500 text-sm mt-1">{errors.stars.message}</p>
          )}
        </div>

        <div className="flex flex-col space-y-1">
          <label className="text-xs font-medium text-stone-700 dark:text-stone-200">
            {s.rating_comment_label}
            <span className="text-xs font-normal text-stone-400 dark:text-stone-500 ms-1">
              {s.common_optional}
            </span>
          </label>
          <textarea
            {...register("comment")}
            rows={2}
            placeholder={s.rating_comment_placeholder}
            className="w-full py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-ember-500 focus:outline-none transition text-xs"
          />
          {errors.comment && (
            <p className="text-red-500 text-sm">{errors.comment.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={pending || isSubmitting}
          className="px-4 py-1.5 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-xs font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
        >
          {pending || isSubmitting ? s.common_please_wait : s.rating_submit}
        </button>
      </form>
    </div>
  );
}

/**
 * Memoized so a cart tap re-rendering the whole menu does not also re-render
 * every rating widget (each one owns a form and two effects) — #267. The only
 * prop is the stable item id; its own aggregate comes from the Redux slice.
 */
export default memo(ItemRating);
