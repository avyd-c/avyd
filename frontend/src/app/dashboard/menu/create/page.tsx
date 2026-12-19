"use client";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { CreateMenuForm } from "@/features/menu/forms/CreateMenuForm";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { useCallback, useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { clearMenu } from "@/store/menu/menuSlice";
import type { menusListItemType } from "@/store/menu/menuSlice";
import { deleteMenu, getMenus } from "@/store/menu/action";
import { isLimitReached } from "@/store/subscription/format";
import { getCurrentPlan } from "@/store/subscription/action";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import CategoryList from "@/components/menus/CategoryList";
import MenuPreviewStep from "@/components/menus/MenuPreviewStep";
import { AppearanceStep } from "@/components/menus/appearance/AppearanceStep";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { cn } from "@/libs/utils";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess, notifyWarning } from "@/libs/toast";
import { CheckCircle2, Trash2 } from "lucide-react";
import {
  draftMenus,
  hasUnsavedWizardWork,
  isDraftMenu,
  menuTreeCounts,
} from "@/features/menu/drafts";

const STEPS = [
  "اطلاعات منو",
  "ظاهر منو",
  "دسته‌ها و آیتم‌ها",
  "بازبینی و اتمام",
];

/**
 * The list endpoint caps `limit` at 100 (backend PaginationQueryDto). A page
 * of 100 is enough for almost every owner; if there are more menus the scan
 * walks the remaining pages so a draft can never hide behind page 1.
 */
const DRAFT_SCAN_LIMIT = 100;

export default function CreateMenuPage() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const pathname = usePathname();
  const menu = useAppSelector((state) => state.menu.menu);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const menuLimitReached =
    currentPlan !== null &&
    isLimitReached(
      currentPlan.plan.limits.menus,
      currentPlan.usage.menus
    );
  // A 0 cap means menus are not part of the plan at all: discarding a draft
  // can never free a slot, so the whole discard surface stays hidden.
  const menusNotInPlan = currentPlan?.plan.limits.menus === 0;

  const [step, setStep] = useState(1);
  // Typed but unsubmitted step-1 input, reported by CreateMenuForm.
  const [formDirty, setFormDirty] = useState(false);
  // Changed but unsaved appearance on step 2, reported by AppearanceStep.
  // «ادامه» is the only thing that persists it, so a forward stepper jump
  // must be blocked while it is true.
  const [appearanceDirty, setAppearanceDirty] = useState(false);
  // An in-app link the owner tried to follow while the wizard had unsaved work.
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  // Draft menus found while the plan cap is reached. `null` = scan running.
  const [drafts, setDrafts] = useState<menusListItemType[] | null>(null);
  const [draftsError, setDraftsError] = useState(false);
  // Ids queued for the discard confirmation dialog.
  const [discardIds, setDiscardIds] = useState<string[] | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    dispatch(clearMenu());
    // A visitor who lands here directly has never loaded the plan, and the
    // item form uses it to decide whether the warehouse (and its recipe) is
    // part of this plan.
    if (currentPlan === null) dispatch(getCurrentPlan());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // اگر کاربر بدون منو وارد مرحله ۲/۳ شد، برگردان به مرحله ۱
  useEffect(() => {
    if (!menu && step > 1) setStep(1);
  }, [menu, step]);

  /**
   * The menu created by step 1 is a draft only while it has no category and no
   * item, read from its live tree. As soon as the wizard adds content it is a
   * real menu, and leaving no longer claims unsaved draft work (issue #104).
   */
  const draftMenu = isDraftMenu(menuTreeCounts(menu));

  /**
   * Leaving mid-wizard abandons either a real draft that keeps consuming the
   * plan quota or typed-but-unsubmitted form input.
   */
  const unsaved =
    hasUnsavedWizardWork({ formDirty, draftMenu }) || appearanceDirty;

  // Hard leaves (reload, tab close, external navigation).
  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Chrome still requires returnValue to be set to show its prompt.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsaved]);

  // In-app route changes: the App Router has no navigation event, so a
  // capture-phase click on an internal link is the hook. Next's Link checks
  // `defaultPrevented`, so preventing the click here stops the navigation and
  // the confirmed dialog pushes the same href instead.
  useEffect(() => {
    if (!unsaved) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      if (href === pathname) return;
      event.preventDefault();
      setPendingHref(href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [unsaved, pathname]);

  // Browser back/forward. `popstate` cannot be cancelled, so this runs in the
  // capture phase (before the App Router's own listener), stops the event,
  // restores the wizard entry (URL and history state) and asks instead.
  useEffect(() => {
    if (!unsaved) return;
    const restoreTo =
      window.location.pathname +
      window.location.search +
      window.location.hash;
    const savedState = window.history.state;
    const onPopState = (event: PopStateEvent) => {
      const target =
        window.location.pathname +
        window.location.search +
        window.location.hash;
      if (target === restoreTo) return;
      event.stopImmediatePropagation();
      window.history.pushState(savedState, "", restoreTo);
      setPendingHref(target);
    };
    window.addEventListener("popstate", onPopState, true);
    return () => window.removeEventListener("popstate", onPopState, true);
  }, [unsaved]);

  /**
   * The full menu list, reduced to 0-category/0-item drafts, and returned so a
   * caller can re-check a stale selection against it (`null` = the scan
   * failed, which must not read as "no drafts"). Only runs while the cap gate
   * is on screen; the wizard itself never scans.
   */
  const loadDrafts = useCallback(async (): Promise<
    menusListItemType[] | null
  > => {
    setDraftsError(false);
    setDrafts(null);
    try {
      const rows: menusListItemType[] = [];
      let page = 1;
      let total = Number.POSITIVE_INFINITY;
      while (rows.length < total) {
        const res = await dispatch(
          getMenus({ page, limit: DRAFT_SCAN_LIMIT })
        ).unwrap();
        const data = (res.data ?? []) as menusListItemType[];
        rows.push(...data);
        total = res.meta?.total ?? rows.length;
        if (data.length === 0) break;
        page += 1;
      }
      const found = draftMenus(rows);
      setDrafts(found);
      return found;
    } catch {
      setDrafts([]);
      setDraftsError(true);
      return null;
    }
  }, [dispatch]);

  useEffect(() => {
    if (!menuLimitReached || menusNotInPlan) return;
    void loadDrafts();
  }, [menuLimitReached, menusNotInPlan, loadDrafts]);

  /**
   * Delete only the confirmed drafts. The list may be minutes old, so it is
   * rescanned first and the selection intersected with it: a menu that gained
   * content elsewhere is never deleted through the draft path.
   */
  const confirmDiscard = async () => {
    if (!discardIds || discardIds.length === 0 || discarding) return;
    setDiscarding(true);
    try {
      const freshDrafts = await loadDrafts();
      if (freshDrafts === null) {
        notifyError("بررسی دوباره پیش‌نویس‌ها انجام نشد و چیزی حذف نشد.");
        return;
      }
      const stillDrafts = discardIds.filter((id) =>
        freshDrafts.some((draft) => draft.id === id)
      );
      if (stillDrafts.length === 0) {
        notifyWarning("این منو دیگر پیش‌نویس نیست و حذف نشد.");
        return;
      }
      if (stillDrafts.length < discardIds.length) {
        notifyWarning("بعضی از منوها دیگر پیش‌نویس نیستند و حذف نشدند.");
      }
      for (const id of stillDrafts) {
        await dispatch(deleteMenu(id)).unwrap();
      }
      notifySuccess(
        stillDrafts.length > 1
          ? "پیش‌نویس‌های ناتمام حذف شدند"
          : "پیش‌نویس ناتمام حذف شد"
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setDiscarding(false);
      setDiscardIds(null);
      await loadDrafts();
      dispatch(getCurrentPlan());
    }
  };

  const stepVariants = {
    hiddenRight: { opacity: 0, x: 8, scale: 0.98 },
    hiddenLeft: { opacity: 0, x: -8, scale: 0.98 },
    visible: { opacity: 1, x: 0, scale: 1 },
  };

  /**
   * Which stepper entries can be tapped.
   *
   * Backwards is always allowed; forwards needs the menu that step 1 creates.
   * Forward is also blocked while the step-1 form holds typed input, which
   * unmounting it would drop without a warning.
   */
  const canNavigate = (target: number) => {
    if (target <= step) return true;
    if (!menu) return false;
    if (step === 1 && formDirty) return false;
    if (step === 2 && appearanceDirty) return false;
    return true;
  };

  // The plan gate and the wizard are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
      ساخت منو
    </h1>
  );

  if (menuLimitReached) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-4">
        {pageTitle}
        <PlanUpgradePrompt
          title="سقف منوهای پلن فعلی پر شده است"
          description={
            menusNotInPlan
              ? "پلن فعلی شما امکان ساخت منو ندارد. برای ایجاد منو، پلن اشتراک خود را ارتقا دهید."
              : drafts && drafts.length > 0
                ? "برای ایجاد منوی جدید، پلن اشتراک خود را ارتقا دهید یا پیش‌نویس‌های ناتمام را حذف کنید."
                : "برای ایجاد منوی جدید، پلن اشتراک خود را ارتقا دهید."
          }
        />

        <ConfirmDialog
          isOpen={discardIds !== null}
          title="حذف پیش‌نویس ناتمام"
          description={
            discardIds && discardIds.length > 1
              ? `${formatNumber(discardIds.length)} پیش‌نویس بدون دسته و آیتم حذف می‌شود. این کار قابل بازگشت نیست.`
              : "این پیش‌نویس بدون دسته و آیتم حذف می‌شود. این کار قابل بازگشت نیست."
          }
          confirmText="بله، حذف کن"
          cancelText="لغو"
          pending={discarding}
          onConfirm={() => void confirmDiscard()}
          onCancel={() => {
            if (!discarding) setDiscardIds(null);
          }}
        />

        {!menusNotInPlan &&
          (draftsError ? (
            <Card className="p-4 sm:p-5 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm text-stone-600 dark:text-stone-300">
                دریافت پیش‌نویس‌های ناتمام انجام نشد.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void loadDrafts()}
                className="motion-reduce:transition-none"
              >
                تلاش دوباره
              </Button>
            </Card>
          ) : drafts === null ? (
            <Card className="p-4 sm:p-5">
              <p className="text-sm text-stone-500 dark:text-stone-400">
                در حال بررسی پیش‌نویس‌های ناتمام...
              </p>
            </Card>
          ) : drafts.length > 0 ? (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                    پیش‌نویس‌های ناتمام
                  </h2>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    این منوها هیچ دسته و آیتمی ندارند و فقط از سقف پلن شما مصرف
                    می‌کنند. با حذفشان یک جای منو آزاد می‌شود.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={discarding}
                  onClick={() => setDiscardIds(drafts.map((draft) => draft.id))}
                  className="motion-reduce:transition-none"
                >
                  <Trash2 size={16} className="me-1" />
                  حذف همه
                </Button>
              </div>
              <ul className="divide-y divide-stone-100 dark:divide-white/5">
                {drafts.map((draft) => (
                  <li
                    key={draft.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-800 dark:text-stone-100 truncate">
                        {draft.name}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        بدون دسته و آیتم
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={discarding}
                      onClick={() => setDiscardIds([draft.id])}
                      className="shrink-0 motion-reduce:transition-none"
                    >
                      <Trash2 size={16} className="me-1" />
                      حذف پیش‌نویس
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null)}
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 md:p-8 max-w-5xl mx-auto space-y-4">
      {pageTitle}

      <ConfirmDialog
        isOpen={pendingHref !== null}
        title="خروج از ساخت منو"
        description={
          draftMenu
            ? "منوی ناتمام شما ساخته شده و تا حذف نشود از سقف پلن کم می‌شود. با خروج، پیش‌نویس ناتمام باقی می‌ماند. خارج می‌شوید؟"
            : "تغییرات ذخیره‌نشده شما از بین می‌رود. خارج می‌شوید؟"
        }
        confirmText="بله، خارج شوم"
        cancelText="ادامه ساخت"
        pending={false}
        tone="default"
        onConfirm={() => {
          const href = pendingHref;
          setPendingHref(null);
          if (href) router.push(href);
        }}
        onCancel={() => setPendingHref(null)}
      />

      {/* Stepper — a thin progress line on a phone, the full trail above it. */}
      <Card padded={false} className="p-3 sm:p-4">
        <div className="sm:hidden space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-stone-500 dark:text-stone-400">
              مرحله {formatNumber(step)} از {formatNumber(STEPS.length)}
            </span>
            <span className="font-semibold text-stone-900 dark:text-stone-100 truncate">
              {STEPS[step - 1]}
            </span>
          </div>
          <div
            className="h-1.5 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={step}
            aria-label="پیشرفت ساخت منو"
          >
            <div
              className="h-full rounded-full bg-ember-500 transition-all motion-reduce:transition-none"
              style={{ width: `${(step / STEPS.length) * 100}%` }}
            />
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2">
          {STEPS.map((label, i) => {
            const n = i + 1;
            const active = step === n;
            const done = step > n;
            const reachable = canNavigate(n);
            return (
              <div key={label} className="flex-1 flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setStep(n)}
                  disabled={!reachable}
                  aria-current={active ? "step" : undefined}
                  title={reachable ? label : "ابتدا مرحله قبل را کامل کنید"}
                  className={cn(
                    "flex min-h-11 min-w-0 items-center gap-2 rounded-xl px-1 text-sm text-start transition-colors motion-reduce:transition-none",
                    reachable
                      ? "cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5"
                      : "cursor-not-allowed opacity-60",
                    active
                      ? "text-ember-700 dark:text-ember-100 font-semibold"
                      : done
                        ? "text-stone-700 dark:text-stone-300"
                        : "text-stone-500 dark:text-stone-400"
                  )}
                >
                  <span
                    className={cn(
                      "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border transition motion-reduce:transition-none shrink-0",
                      active
                        ? "bg-ember-500 text-white border-ember-500 ring-2 ring-ember-500/30"
                        : done
                          ? "bg-ember-500 text-white border-ember-500"
                          : "border-stone-300 dark:border-white/10 text-stone-500 dark:text-stone-400"
                    )}
                  >
                    {done ? <CheckCircle2 size={14} /> : formatNumber(n)}
                  </span>
                  <span className="truncate">{label}</span>
                </button>
                {n < STEPS.length && (
                  <div
                    className={cn(
                      "flex-1 h-[2px] rounded-full mx-1",
                      step > n
                        ? "bg-ember-500"
                        : "bg-stone-200 dark:bg-white/10"
                    )}
                  />
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="relative">
        <AnimatePresence mode="wait" initial={false}>
          {step === 1 && (
            <motion.div
              key="step1"
              variants={stepVariants}
              initial={reduceMotion ? false : "hiddenLeft"}
              animate="visible"
              exit={reduceMotion ? { opacity: 0 } : "hiddenLeft"}
              transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeInOut" }}
            >
              <CreateMenuForm
                nextStep={() => setStep(2)}
                onDirtyChange={setFormDirty}
              />
            </motion.div>
          )}
          {step === 2 && (
            <motion.div
              key="step2"
              variants={stepVariants}
              initial={reduceMotion ? false : "hiddenRight"}
              animate="visible"
              exit={reduceMotion ? { opacity: 0 } : "hiddenLeft"}
              transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeInOut" }}
            >
              <AppearanceStep
                nextStep={() => setStep(3)}
                prevStep={() => setStep(1)}
                onDirtyChange={setAppearanceDirty}
              />
            </motion.div>
          )}
          {step === 3 && (
            <motion.div
              key="step3"
              variants={stepVariants}
              initial={reduceMotion ? false : "hiddenRight"}
              animate="visible"
              exit={reduceMotion ? { opacity: 0 } : "hiddenLeft"}
              transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeInOut" }}
            >
              <CategoryList
                nextStep={() => setStep(4)}
                prevStep={() => setStep(2)}
                onExit={(href) => {
                  if (unsaved) setPendingHref(href);
                  else router.push(href);
                }}
              />
            </motion.div>
          )}
          {step === 4 && (
            <motion.div
              key="step4"
              variants={stepVariants}
              initial={reduceMotion ? false : "hiddenRight"}
              animate="visible"
              exit={reduceMotion ? { opacity: 0 } : "hiddenLeft"}
              transition={{ duration: reduceMotion ? 0 : 0.25, ease: "easeInOut" }}
            >
              <MenuPreviewStep
                prevStep={() => setStep(3)}
                editMenu={() => setStep(1)}
                editAppearance={() => setStep(2)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
