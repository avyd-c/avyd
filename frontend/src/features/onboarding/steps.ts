/**
 * Pure derivation of the dashboard first-run checklist.
 *
 * The checklist is the newcomer's map: business identity → first digital menu
 * → printable QR → a test order *when the plan actually allows ordering*.
 * Nothing here imports React, the store or axios; the component feeds it the
 * real slice values it already holds and `steps.spec.ts` pins the rules:
 *
 * - a step is `done` only from real state (a saved business name, an existing
 *   menu / order, an actually opened QR page), never from "the request did not
 *   fail" or "the prerequisite exists";
 * - while the underlying count is still loading the step stays `loading`, so
 *   the card never flashes an unchecked row before the answer arrives;
 * - the order step exists only when the plan gate says `allowed` — a free plan
 *   cannot take orders, so showing it would only lead to a 403;
 * - a failed read is `todo`, not `done`.
 */

export type OnboardingStepId = "business" | "menu" | "qr" | "order";

/**
 * `loading` is a first-class state: rendering it as "not done" would tell a
 * newcomer they have no menu before the list request has even answered.
 */
export type OnboardingStepState = "done" | "todo" | "loading";

/** One remote read's state, mapped from the slice by the component. */
export type OnboardingDataState = "loading" | "ready" | "error";

/**
 * The plan's answer for the order capability. `unknown` (no plan snapshot
 * yet) is deliberately distinct from `blocked`: both hide the step, but only
 * `allowed` shows it, so a step that can only 403 never renders.
 */
export type OrdersGate = "unknown" | "allowed" | "blocked";

export interface OnboardingStep {
  id: OnboardingStepId;
  /** Short imperative line, Persian (the dashboard is Persian-only). */
  label: string;
  /** One supporting sentence, never the only carrier of the state. */
  description: string;
  /** Direct destination for the step. */
  href: string;
  state: OnboardingStepState;
}

export interface OnboardingMenusInput {
  /** Number of menus the owner has (0 while unknown). */
  count: number;
  state: OnboardingDataState;
  /** First menu id when the list is loaded, so QR can deep-link to it. */
  firstMenuId?: string | null;
}

export interface OnboardingOrdersInput {
  /** Number of orders the owner has (0 while unknown). */
  count: number;
  state: OnboardingDataState;
  gate: OrdersGate;
}

export interface OnboardingInput {
  /** The owner's saved business name; blank means the profile is untouched. */
  businessName?: string | null;
  /**
   * Whether the owner has opened a menu's QR page at least once (persisted in
   * the `ui` slice). It is the only honest completion signal for the QR step:
   * a menu existing means the QR *can* be printed, not that it was.
   */
  qrSeen?: boolean;
  menus: OnboardingMenusInput;
  orders: OnboardingOrdersInput;
}

/**
 * The minimum business-profile signal: a saved, non-blank business name.
 * The dashboard hero greets with it, and the menu flows read it, so an empty
 * one is exactly the "you are still «کاربر جدید»" state the checklist targets.
 * A whitespace-only value is not a name.
 */
export function hasBusinessProfile(businessName?: string | null): boolean {
  return typeof businessName === "string" && businessName.trim().length > 0;
}

/**
 * A count-backed step: a positive count is real completion; zero is only
 * "not done" once the read settled. Loading stays loading, and a failed read
 * stays todo (never done, never an endless spinner).
 */
function dataStepState(
  count: number,
  state: OnboardingDataState
): OnboardingStepState {
  if (Number.isFinite(count) && count > 0) return "done";
  if (state === "loading") return "loading";
  return "todo";
}

/**
 * The visible checklist for the current account, in reading order.
 *
 * `qr` is driven by its own persisted visit flag, never by the menu count:
 * tying it to the menu made it flip together with `menu`, so it taught nothing
 * and a free owner effectively had two steps. The link still deep-links to the
 * first menu's QR page as soon as its id is known (the menus list otherwise),
 * because the step stays actionable before a menu exists.
 */
export function onboardingSteps({
  businessName,
  qrSeen = false,
  menus,
  orders,
}: OnboardingInput): OnboardingStep[] {
  const menuState = dataStepState(menus.count, menus.state);

  const steps: OnboardingStep[] = [
    {
      id: "business",
      label: "تکمیل اطلاعات کسب‌وکار",
      description: "نام و مشخصات کسب‌وکارت را وارد کن.",
      href: "/dashboard/settings/profile",
      state: hasBusinessProfile(businessName) ? "done" : "todo",
    },
    {
      id: "menu",
      label: "ساخت اولین منو",
      description: "منوی دیجیتال با دسته‌بندی و آیتم بساز.",
      href: "/dashboard/menu/create",
      state: menuState,
    },
    {
      id: "qr",
      label: "مشاهده و چاپ QR منو",
      description: "QR میزها را چاپ کن و روی میزها بگذار.",
      href: menus.firstMenuId
        ? `/dashboard/menus/${menus.firstMenuId}/qr`
        : "/dashboard/menus",
      state: qrSeen ? "done" : "todo",
    },
  ];

  // Only a plan that includes ordering gets the step: free can define a menu
  // but cannot take orders, so its CTA could only end in a 403.
  if (orders.gate === "allowed") {
    steps.push({
      id: "order",
      label: "ثبت اولین سفارش آزمایشی",
      description: "یک سفارش آزمایشی در صندوق ثبت کن.",
      href: "/dashboard/pos",
      state: dataStepState(orders.count, orders.state),
    });
  }

  return steps;
}

export interface OnboardingProgress {
  total: number;
  done: number;
  /** 0-100, rounded; 0 for an empty list rather than a divide by zero. */
  percent: number;
  /** True only when there is at least one step and all of them are done. */
  allDone: boolean;
}

/** Counts the visible steps; loading steps are simply not done yet. */
export function onboardingProgress(
  steps: readonly OnboardingStep[]
): OnboardingProgress {
  const total = steps.length;
  const done = steps.filter((step) => step.state === "done").length;
  return {
    total,
    done,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
    allDone: total > 0 && done === total,
  };
}

/**
 * The card renders only while there is something left to guide: dismissed by
 * the owner, or every visible step done, means it disappears for good / for
 * now. Loading steps keep it visible.
 */
export function shouldShowOnboarding(
  steps: readonly OnboardingStep[],
  dismissed: boolean
): boolean {
  if (dismissed) return false;
  return steps.length > 0 && !onboardingProgress(steps).allDone;
}
