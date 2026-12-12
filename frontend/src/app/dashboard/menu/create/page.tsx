"use client";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { CreateMenuForm } from "@/features/menu/forms/CreateMenuForm";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { useState, useEffect } from "react";
import { clearMenu } from "@/store/menu/menuSlice";
import { isLimitReached } from "@/store/subscription/format";
import { getCurrentPlan } from "@/store/subscription/action";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import CategoryList from "@/components/menus/CategoryList";
import MenuPreviewStep from "@/components/menus/MenuPreviewStep";
import { Card } from "@/components/Card";
import { cn } from "@/libs/utils";
import { formatNumber } from "@/libs/price";
import { CheckCircle2 } from "lucide-react";

const STEPS = ["اطلاعات منو", "دسته‌ها و آیتم‌ها", "بازبینی و اتمام"];

export default function CreateMenuPage() {
  const dispatch = useAppDispatch();
  const menu = useAppSelector((state) => state.menu.menu);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const menuLimitReached =
    currentPlan !== null &&
    isLimitReached(
      currentPlan.plan.limits.menus,
      currentPlan.usage.menus
    );

  const [step, setStep] = useState(1);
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

  const stepVariants = {
    hiddenRight: { opacity: 0, x: 8, scale: 0.98 },
    hiddenLeft: { opacity: 0, x: -8, scale: 0.98 },
    visible: { opacity: 1, x: 0, scale: 1 },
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
          description="برای ایجاد منوی جدید، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-4 md:p-8 max-w-5xl mx-auto space-y-4">
      {pageTitle}
      {/* Stepper — a thin progress line on a phone, the full trail above it. */}
      <Card className="p-3 sm:p-4">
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
            return (
              <div key={label} className="flex-1 flex items-center gap-2 min-w-0">
                <div
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex items-center gap-2 text-sm min-w-0",
                    active
                      ? "text-ember-700 dark:text-ember-100 font-semibold"
                      : done
                        ? "text-stone-700 dark:text-stone-300"
                        : "text-stone-400 dark:text-stone-500"
                  )}
                >
                  <span
                    className={cn(
                      "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border transition motion-reduce:transition-none shrink-0",
                      active
                        ? "bg-ember-500 text-white border-ember-500 ring-2 ring-ember-500/30"
                        : done
                          ? "bg-ember-500 text-white border-ember-500"
                          : "border-stone-300 dark:border-white/10 text-stone-400 dark:text-stone-500"
                    )}
                  >
                    {done ? <CheckCircle2 size={14} /> : formatNumber(n)}
                  </span>
                  <span className="truncate">{label}</span>
                </div>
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
              <CreateMenuForm nextStep={() => setStep(2)} />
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
              <CategoryList
                nextStep={() => setStep(3)}
                prevStep={() => setStep(1)}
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
              <MenuPreviewStep
                prevStep={() => setStep(2)}
                editMenu={() => setStep(1)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
