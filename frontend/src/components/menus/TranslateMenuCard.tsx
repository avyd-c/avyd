"use client";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Languages, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { translateMenu } from "@/store/menu/action";
import {
  languageLabel,
  translatableLanguages,
} from "@/features/menu/languages";
import type { MenuTranslateMenuSummary } from "@/features/menu/schemas";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";

const targetSchema = z.object({
  to: z.string().min(1, "یک زبان انتخاب کنید"),
});

/** Gap between passes. Must exceed the route's throttle window. */
const PASS_GAP_MS = 15000;

/**
 * The one-click whole-menu translation.
 *
 * One pass translates up to a capped number of texts, so a large menu answers
 * with `remaining > 0`; this card then starts the next pass on its own until
 * nothing is left, which is the single click the owner asked for. A pass that
 * translates nothing (the vendor is quota-spent or down) stops the loop
 * instead of hammering it — the toast says what happened.
 *
 * Rows that already carry a translation are never overwritten: the pass only
 * fills what is empty, so running it again after hand-editing a row is safe.
 */
/**
 * A throttled pass is a pause, not a failure: the menu is not finished, the
 * limiter simply needs its window. `handleError` rejects with the response
 * envelope, so the status is `statusCode`; the raw axios shape is checked too
 * so this keeps working if the thunk's error path changes.
 */
const isThrottled = (err: unknown) => {
  const value = err as { statusCode?: number; response?: { status?: number } };
  return value?.statusCode === 429 || value?.response?.status === 429;
};

export function TranslateMenuCard({
  disabled = false,
  disabledReason,
}: {
  disabled?: boolean;
  /**
   * Why the run is blocked, shown under the controls. The menu editor passes
   * this while its language/settings sections hold unsaved edits: the pass
   * writes straight to the published menu, so it must never race a draft.
   */
  disabledReason?: string;
}) {
  const dispatch = useAppDispatch();
  const menu = useAppSelector((state) => state.menu.menu);
  const translatePending = useAppSelector(
    (state) => state.menu.translatePending
  );

  const targets = translatableLanguages(menu?.languages, menu?.defaultLanguage);
  // The pass writes directly to the published menu (it is not part of any
  // editor draft), so the click lands behind a confirm first: the owner has
  // to agree to a server-side write they cannot undo from the form.
  const [confirmRun, setConfirmRun] = useState(false);
  const [lastPass, setLastPass] = useState<{
    translated: number;
    failed: number;
    remaining: number;
  } | null>(null);

  const form = useForm<z.infer<typeof targetSchema>>({
    resolver: zodResolver(targetSchema),
    defaultValues: { to: targets[0] ?? "" },
    mode: "onChange",
  });

  const target = form.watch("to") || targets[0] || "";

  // `defaultValues` is captured on first render when the menu may still be
  // loading — sync the select once its options arrive so the UI never shows
  // "انتخاب زبان" while executing against a fallback target.
  useEffect(() => {
    if (!form.getValues("to") && targets[0]) {
      form.setValue("to", targets[0], { shouldValidate: true });
    }
  }, [form, targets]);

  // The auto-continue loop needs the current target across renders without
  // re-arming the effect on every pick, and an unmount must cancel a pending
  // pass rather than dispatch into a dead component. React Strict Mode mounts,
  // unmounts and remounts in development, so the flag is re-armed on every
  // mount: without that, the first (discarded) mount's cleanup would leave it
  // `false` forever and the loop would silently stop after one pass.
  const targetRef = useRef(target);
  targetRef.current = target;
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Counters describe the language they were produced for — switching the
  // target must not leave the previous run's numbers on screen.
  useEffect(() => {
    setLastPass(null);
  }, [target]);

  const runPass = async () => {
    if (!menu?.id || !targetRef.current) return;
    try {
      const res = (await dispatch(
        translateMenu({ id: menu.id, to: targetRef.current })
      ).unwrap()) as { message?: string; data?: MenuTranslateMenuSummary };
      const summary = res?.data;
      if (!summary) {
        notifyError("پاسخی از سرور دریافت نشد");
        return;
      }
      setLastPass({
        translated: summary.translated,
        failed: summary.failed,
        remaining: summary.remaining,
      });

      if (summary.translated === 0) {
        // Nothing landed: either the vendor refused every field or there was
        // nothing to do. Both are terminal for this click.
        notifyError(
          summary.failed > 0
            ? "ترجمه‌ای انجام نشد؛ سرویس ترجمه در دسترس نیست. بعداً دوباره تلاش کنید."
            : "همه متن‌ها از قبل ترجمه شده‌اند."
        );
        return;
      }

      if (summary.remaining > 0) {
        // More passes to go: pause, then continue — the owner asked for one
        // click, not one click per pass. The pause also has to clear the
        // route's throttle (`POST /menu/translate-menu` allows 4 per minute),
        // so a large menu resumes on its own instead of the 5th pass failing.
        // No toast per pass: the counters line below carries the progress.
        setTimeout(() => {
          if (mountedRef.current) void runPass();
        }, PASS_GAP_MS);
        return;
      }

      notifySuccess(
        res.message,
        `${formatNumber(summary.translated)} متن ترجمه شد`
      );
    } catch (err) {
      // A throttled pass is a pause, not a failure: the menu is not finished,
      // the limiter simply needs its window. Re-arming keeps the one click a
      // one click; anything else is reported.
      if (isThrottled(err)) {
        setTimeout(() => {
          if (mountedRef.current) void runPass();
        }, PASS_GAP_MS);
        return;
      }
      notifyError(err, "ترجمه منو انجام نشد");
    }
  };

  const busy = translatePending;

  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">
        <Languages size={18} className="text-ember-600 dark:text-ember-200" />
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
          ترجمه خودکار کل منو
        </h2>
      </div>
      <p className="text-sm text-stone-500 dark:text-stone-400">
        با یک کلیک، نام و توضیحات منو و همه دسته‌ها و آیتم‌ها به زبان انتخاب‌شده
        ترجمه می‌شوند. این ترجمه مستقیم روی منوی منتشرشده ثبت می‌شود و فقط
        متن‌های خالی را پر می‌کند؛ ترجمه‌های دستی بازنویسی نمی‌شوند و
        می‌توانید بعداً همه را ویرایش کنید.
      </p>

      {targets.length === 0 ? (
        <p className="text-xs text-stone-500 dark:text-stone-400 rounded-xl border border-dashed border-stone-300 dark:border-white/20 p-3">
          منو تک‌زبانه است. برای ترجمه، ابتدا در بخش «زبان‌های منو» زبان دیگری
          را فعال کنید.
        </p>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="sm:w-56">
            <SelectInput
              control={form.control}
              name="to"
              label="زبان مقصد"
              placeholder="انتخاب زبان"
              options={targets.map((code) => ({
                value: code,
                label: languageLabel(code),
              }))}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setConfirmRun(true)}
            disabled={busy || disabled || !target || !menu?.id}
            className="gap-2 shrink-0 min-h-11"
          >
            {busy ? (
              <Loader2 size={16} className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Sparkles size={16} />
            )}
            {busy ? "در حال ترجمه..." : "ترجمه خودکار کل منو"}
          </Button>
        </div>
      )}

      {disabled && disabledReason && (
        <p className="text-xs text-amber-800 dark:text-amber-300 rounded-xl border border-amber-500/30 bg-amber-500/10 dark:bg-amber-500/15 p-3">
          {disabledReason}
        </p>
      )}

      {busy && (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          در حال ترجمه به {languageLabel(target)}… منوی بزرگ ممکن است چند
          نوبت طول بکشد؛ این صفحه را نبندید.
        </p>
      )}

      {!busy && lastPass && (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          {formatNumber(lastPass.translated)} متن ترجمه شد
          {lastPass.failed > 0 && (
            <span className="text-red-600 dark:text-red-400">
              {`، ${formatNumber(lastPass.failed)} متن ناموفق`}
            </span>
          )}
          {lastPass.remaining > 0 &&
            `، ${formatNumber(lastPass.remaining)} متن باقی مانده — دوباره کلیک کنید`}
          .
        </p>
      )}

      <ConfirmDialog
        isOpen={confirmRun}
        title="ترجمهٔ گروهی منو"
        description="این عملیات مستقیم روی منوی منتشرشده ثبت می‌شود و فقط متن‌های خالی به زبان انتخاب‌شده پر می‌شوند؛ ترجمه‌های دستی بازنویسی نمی‌شوند. ادامه می‌دهید؟"
        confirmText="شروع ترجمه"
        tone="default"
        onConfirm={() => {
          setConfirmRun(false);
          void runPass();
        }}
        onCancel={() => setConfirmRun(false)}
      />
    </Card>
  );
}
