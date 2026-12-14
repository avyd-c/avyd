"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Minus, Plus, Search, ShoppingCart, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenu, getMenus } from "@/store/menu/action";
import {
  buildManualOrderBody,
  createManualOrder,
  type OrderLineSelection,
} from "@/store/order/action";
import { getOpenShift } from "@/store/shift/action";
import { getCashRegisters } from "@/store/cashRegister/action";
import { getCurrentPlan } from "@/store/subscription/action";
import {
  featureGate,
  upgradeTargetForFeature,
} from "@/store/subscription/format";
import type { menuItemType } from "@/store/menu/menuSlice";
import { isEmployeeRole } from "@/store/user/role";
import {
  lineUnitPrice,
  orderLineKey,
  selectionsFromPicks,
  selectionsLabel,
  validateLineSelections,
} from "@/features/order/line-options";
import {
  classifyReplayError,
  enqueueOrder,
  newIdempotencyKey,
} from "@/features/order/offline-queue";
import {
  replayErrorInput,
  shouldEnqueueOnCreateFailure,
} from "@/features/order/offline-replay";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifySuccess, notifyError, notifyWarning } from "@/libs/toast";
import { Button } from "@/components/Button";
import OfflineQueueBanner from "@/components/orders/OfflineQueueBanner";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";

const PAYMENT_METHODS = [
  { value: "cash", label: "نقدی" },
  { value: "card", label: "کارت" },
  { value: "credit", label: "اعتباری" },
] as const;

type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

const ORDER_TYPES = [
  { value: "dine_in", label: "سالن" },
  { value: "takeaway", label: "بیرون‌بر" },
  { value: "delivery", label: "ارسال" },
] as const;

/** One cart line: an item plus its canonical option picks. */
type PosLine = {
  key: string;
  menuItemId: string;
  qty: number;
  selections: OrderLineSelection[];
};

/**
 * Staff + owner POS (cash contract).
 * - role=employee: sells on their own open register only. The register is
 *   read from `GET /shift/open` and NEVER sent — `POST /order/create` carries
 *   `paymentMethod` only (REQUIRED, 400 without it) and the server resolves
 *   the register, answering 400 `shift.no_open_shift` with source `pos` when
 *   there is none. Without an open shift the page points at «شیفت من».
 * - role=user/admin: the register picker lists the assigned/all registers
 *   (`GET /cash-register/`, tolerant of `[]`) and both `cashRegisterId` and
 *   `paymentMethod` are optional — a picked register is sent, an empty pick
 *   sells without one. `credit` needs a phone for every role.
 */
export default function StaffPosPage() {
  const dispatch = useAppDispatch();
  const openShift = useAppSelector((state) => state.shift.openShift);
  const openShiftPending = useAppSelector((state) => state.shift.openShiftPending);
  const openShiftError = useAppSelector((state) => state.shift.openShiftError);
  const menus = useAppSelector((state) => state.menu.menus);
  const menu = useAppSelector((state) => state.menu.menu);
  const menuPending = useAppSelector((state) => state.menu.pending);
  const menuError = useAppSelector((state) => state.menu.error);
  // The envelope behind `menuError`: only it carries the 403 status.
  const menuLastError = useAppSelector((state) => state.menu.lastError);
  const orderPending = useAppSelector((state) => state.order.pending);
  const registers = useAppSelector((state) => state.cashRegister.items);
  const userRole = useAppSelector((state) => state.user.user?.role);
  const isEmployee = isEmployeeRole(userRole);
  // `/subscription/me` resolves the caller's own row; for an employee that is
  // their (plan-less) staff identity, not the tenant's plan the backend
  // enforces. So staff pages skip the client gate instead of guessing «free».
  const planGated = !isEmployee;
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const plans = useAppSelector((state) => state.subscription.plans);
  const planPending = useAppSelector((state) => state.subscription.pending);

  const [menuId, setMenuId] = useState("");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, PosLine>>({});
  // Pending single-select picks per item, group name → option name.
  const [picks, setPicks] = useState<Record<string, Record<string, string>>>({});
  const [pickerNotice, setPickerNotice] = useState<{
    itemId: string;
    message: string;
  } | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [registerId, setRegisterId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [discountCode, setDiscountCode] = useState("");
  const [orderType, setOrderType] = useState<string>("");
  const [table, setTable] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [openShiftReady, setOpenShiftReady] = useState(false);
  const [planChecked, setPlanChecked] = useState(currentPlan !== null);
  // Bumped after an enqueue so the offline banner re-reads the queue.
  const [queueVersion, setQueueVersion] = useState(0);
  // Key of the last failed submit. A retry of the same body reuses it, so an
  // order the server may already have created is replayed, never duplicated.
  const pendingSubmitRef = useRef<{ key: string; fingerprint: string } | null>(
    null
  );

  /*
    The plan is the gate for the whole page: `POST /order/create` asserts the
    `orders` feature, so a free plan could build a cart and only learn at the
    end that it can never be submitted. Fetch the snapshot once if the
    layout-level bootstrap has not resolved it; while it is unknown nothing is
    dispatched and neither answer is guessed.
  */
  useEffect(() => {
    if (!planGated || currentPlan !== null || planChecked || planPending) return;
    let active = true;
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => {
        if (active) setPlanChecked(true);
      });
    return () => {
      active = false;
    };
  }, [dispatch, currentPlan, planChecked, planPending, planGated]);

  const planReady = !planGated || currentPlan !== null || planChecked;
  const ordersGate = featureGate(currentPlan?.plan.limits, "orders");
  const ordersAllowed = !planGated || ordersGate === "allowed";

  const retryPlan = () => {
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => setPlanChecked(true));
  };

  useEffect(() => {
    if (!ordersAllowed) return;
    dispatch(getOpenShift()).finally(() => setOpenShiftReady(true));
    dispatch(getMenus(undefined));
    dispatch(getCashRegisters());
  }, [dispatch, ordersAllowed]);

  // The server falls back to the owner's first menu when no menuId is sent;
  // the catalog follows the same rule so the picker and the order agree.
  useEffect(() => {
    if (!ordersAllowed) return;
    if (!menuId && menus.length > 0) setMenuId(menus[0].id);
  }, [menus, menuId, ordersAllowed]);

  useEffect(() => {
    if (!ordersAllowed) return;
    if (menuId) dispatch(getMenu(menuId));
  }, [dispatch, menuId, ordersAllowed]);

  // Owner convenience: when the owner has a self-open shift, default the
  // picker to that register — still changeable, still optional.
  useEffect(() => {
    if (!isEmployee && !registerId) {
      const openRegisterId = (openShift as { cashRegisterId?: unknown } | null)
        ?.cashRegisterId;
      if (typeof openRegisterId === "string" && openRegisterId) {
        setRegisterId(openRegisterId);
      }
    }
  }, [isEmployee, openShift, registerId]);

  const catalog = useMemo(() => {
    if (!menu || menu.id !== menuId) return [];
    const q = search.trim();
    return (menu.categories ?? []).flatMap((category) =>
      (category.items ?? [])
        .filter((item) => item.available)
        .filter((item) => !q || item.name.includes(q))
        .map((item) => ({ ...item, categoryName: category.name }))
    );
  }, [menu, menuId, search]);

  const byId = useMemo(() => {
    const map = new Map<string, menuItemType>();
    for (const category of menu?.categories ?? [])
      for (const item of category.items ?? []) map.set(item.id, item);
    return map;
  }, [menu]);

  const reloadCatalog = () => {
    dispatch(getMenus(undefined));
    if (menuId) dispatch(getMenu(menuId));
  };

  // One decision for loading / empty / error / stale (#100): a failed menu
  // fetch must never render as «آیتم موجودی پیدا نشد».
  const catalogState = classifyLoad({
    pending: menuPending,
    error: menuError,
    count: catalog.length,
  });

  const lines = useMemo(
    () => Object.values(cart).filter((line) => line.qty > 0),
    [cart]
  );

  const total = lines.reduce((sum, line) => {
    const item = byId.get(line.menuItemId);
    return (
      sum +
      (item ? lineUnitPrice(item.price, item.optionGroups, line.selections) : 0) *
        line.qty
    );
  }, 0);

  const registerName = useMemo(() => {
    const openRegisterId = (openShift as { cashRegisterId?: unknown } | null)
      ?.cashRegisterId;
    if (typeof openRegisterId !== "string") return null;
    const found = (
      registers as { _id: string; name?: string }[]
    ).find((r) => r._id === openRegisterId);
    return found?.name ?? null;
  }, [openShift, registers]);

  const changeQty = (
    menuItemId: string,
    selections: OrderLineSelection[],
    delta: number
  ) => {
    const key = orderLineKey(menuItemId, selections);
    setCart((prev) => {
      const nextQty = (prev[key]?.qty ?? 0) + delta;
      if (nextQty <= 0) {
        const rest = { ...prev };
        delete rest[key];
        return rest;
      }
      return {
        ...prev,
        [key]: { key, menuItemId, qty: nextQty, selections },
      };
    });
  };

  const removeLine = (key: string) =>
    setCart((prev) => {
      const rest = { ...prev };
      delete rest[key];
      return rest;
    });

  const pickOption = (itemId: string, groupName: string, optionName: string) => {
    setPicks((prev) => {
      const current = prev[itemId] ?? {};
      const next = { ...current };
      // Tapping the active chip clears the group: an optional pick must be
      // removable, and a required one then shows the missing notice again.
      if (next[groupName] === optionName) {
        delete next[groupName];
      } else {
        next[groupName] = optionName;
      }
      return { ...prev, [itemId]: next };
    });
    setPickerNotice(null);
  };

  /**
   * Adds one of the item's currently picked configuration. Required groups
   * are checked here first, so the backend's 400 is never the first feedback.
   */
  const addToCart = (item: menuItemType) => {
    const groups = item.optionGroups ?? [];
    const selections = selectionsFromPicks(groups, picks[item.id]);
    if (groups.length > 0) {
      const invalid = validateLineSelections(groups, selections);
      if (invalid) {
        setPickerNotice({ itemId: item.id, message: invalid });
        return;
      }
    }
    setPickerNotice(null);
    changeQty(item.id, selections, 1);
  };

  /** Back to an empty ticket; the order is either created or safely queued. */
  const resetForm = () => {
    pendingSubmitRef.current = null;
    setCart({});
    setPicks({});
    setPickerNotice(null);
    setCustomerName("");
    setCustomerPhone("");
    setPaymentMethod("");
    setDiscountCode("");
    setOrderType("");
    setTable("");
    setFormError(null);
  };

  const handleSubmit = async () => {
    if (orderType === "dine_in" && !table.trim()) {
      setFormError("برای سفارش سالن شماره میز الزامی است.");
      return;
    }
    const built = buildManualOrderBody({
      isEmployee,
      menuId: menuId || undefined,
      items: lines.map((line) => ({
        menuItemId: line.menuItemId,
        qty: line.qty,
        selections: line.selections,
        // Enforce the backend's own option rules before the request.
        optionGroups: byId.get(line.menuItemId)?.optionGroups ?? [],
      })),
      type: orderType,
      table: table.trim() || undefined,
      customerName,
      customerPhone: customerPhone || undefined,
      // Employee calls never carry a register — the server resolves it from
      // the caller's own open shift. Owner calls carry the picked one.
      cashRegisterId: isEmployee ? undefined : registerId || undefined,
      paymentMethod: paymentMethod || undefined,
      // #197: optional promo code; the builder trims it and drops a blank one.
      discountCode,
    });
    if (!built.body) {
      // Employees without an open shift hit the same wall the server would
      // (400 `shift.no_open_shift`): point at «شیفت من» instead of selling.
      if (isEmployee && !openShift) {
        setFormError("شیفت بازی نداری — اول از صفحهٔ «شیفت من» صندوق را باز کن.");
      } else {
        setFormError(built.error ?? "ثبت سفارش انجام نشد.");
      }
      return;
    }
    if (isEmployee && !openShift) {
      setFormError("شیفت بازی نداری — اول از صفحهٔ «شیفت من» صندوق را باز کن.");
      return;
    }
    const body = built.body;
    setFormError(null);

    // One key per logical submit, reused while the built body is unchanged
    // (#290): a retry after a lost response is answered by the server with the
    // original order instead of creating a second one.
    const fingerprint = JSON.stringify(body);
    const previous = pendingSubmitRef.current;
    const idempotencyKey =
      previous && previous.fingerprint === fingerprint
        ? previous.key
        : newIdempotencyKey();

    try {
      const res = await dispatch(
        createManualOrder({ ...body, idempotencyKey })
      ).unwrap();
      const envelope = res as { message?: string };
      notifySuccess(envelope?.message, "سفارش ثبت شد");
      resetForm();
    } catch (err) {
      // The server may have created the order even though this attempt
      // failed: keep the key so the next submit of the same body is a replay.
      pendingSubmitRef.current = { key: idempotencyKey, fingerprint };
      const kind = classifyReplayError(replayErrorInput(err));
      if (!shouldEnqueueOnCreateFailure(kind)) {
        notifyError(err);
        return;
      }
      /*
        The server never answered (offline, timeout, 5xx) or throttled us.
        Keep the order: park the exact body under the same key the request
        used, so the replay is a server-side no-op if the first attempt did
        land. The cart is only cleared once the queue is durably written.
      */
      const queued = enqueueOrder({
        kind: "manual",
        body,
        idempotencyKey,
      });
      setQueueVersion((version) => version + 1);
      if (queued.persisted) {
        resetForm();
        notifyWarning(
          "اتصال برقرار نشد؛ سفارش در صف ارسال ذخیره شد و خودکار ارسال می‌شود."
        );
        if (queued.dropped?.length) {
          notifyWarning(
            `${formatNumber(queued.dropped.length)} سفارش قدیمی‌تر از صف حذف شد؛ ظرفیت صف پر شده بود.`
          );
        }
      } else {
        notifyError("ذخیرهٔ سفارش در صف ممکن نشد؛ سبد را دوباره بررسی کنید.");
      }
    }
  };

  // Employees sell on their own open register only — no picker, no sale
  // without an open shift. Owners pick a register (or none) and sell freely.
  const showOpenShiftLoading =
    !openShiftReady ||
    (openShiftPending && !openShift && !openShiftError);
  const showOpenShiftError = !!openShiftError && !openShift;

  // Every branch below is the same route in a different state; one heading
  // literal keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
      ثبت سفارش
    </h1>
  );

  /*
    Plan gate before the shift gates: with `orders` off there is nothing to
    sell, and an employee's shift state is irrelevant until the plan allows it.
    While the plan is unknown the page shows a neutral note and dispatches
    nothing; a failed snapshot offers a retry instead of guessing «allowed».
  */
  if (!planReady || (planGated && ordersGate !== "allowed")) {
    return (
      <div className="space-y-6">
        {pageTitle}
        {!planReady ? (
          <Card className="space-y-3">
            <p className="text-sm text-stone-500 dark:text-stone-400">
              در حال بررسی پلن اشتراک...
            </p>
          </Card>
        ) : ordersGate === "unknown" ? (
          <Card className="space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">
              دریافت اطلاعات پلن اشتراک ناموفق بود.
            </p>
            <Button type="button" onClick={retryPlan}>
              تلاش مجدد
            </Button>
          </Card>
        ) : (
          <PlanUpgradePrompt
            title="سفارش‌دهی در پلن فعلی شما فعال نیست"
            description="برای ثبت سفارش در صندوق فروش، پلن اشتراک خود را ارتقا دهید."
            requiredPlan={upgradeTargetForFeature(plans, "orders")}
          />
        )}
      </div>
    );
  }

  if (isEmployee && showOpenShiftLoading) {
    return (
      <div className="space-y-6">
        {pageTitle}
        <Card className="space-y-3">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت شیفت...
          </p>
        </Card>
      </div>
    );
  }
  if (isEmployee && showOpenShiftError) {
    return (
      <div className="space-y-6">
        {pageTitle}
        <Card className="space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400 mb-3">
            دریافت شیفت با خطا مواجه شد.
          </p>
          <Button type="button" onClick={() => dispatch(getOpenShift())}>
            تلاش مجدد
          </Button>
        </Card>
      </div>
    );
  }
  if (isEmployee && !openShift) {
    return (
      <div className="space-y-6">
        {pageTitle}
        <Card className="space-y-3">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            شیفت بازی نداری — فروش فقط روی صندوقِ بازِ خودت انجام می‌شود. اول
            صندوق را باز کن.
          </p>
          <Link
            href="/dashboard/my-shift"
            className="inline-flex items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 disabled:opacity-50 cursor-pointer bg-ember-500 hover:bg-ember-600 text-white shadow-sm px-4 py-2 text-sm"
          >
            رفتن به «شیفت من»
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {pageTitle}

      <OfflineQueueBanner refreshToken={queueVersion} />

      <Card className="flex flex-wrap items-center gap-3 text-sm">
        {isEmployee ? (
          <>
            <span className="text-stone-500 dark:text-stone-400">
              صندوق باز:
            </span>
            <span className="font-bold text-stone-900 dark:text-stone-100">
              {registerName ?? "—"}
            </span>
          </>
        ) : (
          <>
            <label
              htmlFor="pos-register"
              className="text-stone-500 dark:text-stone-400"
            >
              صندوق:
            </label>
            <select
              id="pos-register"
              aria-label="انتخاب صندوق"
              value={registerId}
              onChange={(e) => setRegisterId(e.target.value)}
              className="py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 focus:ring-2 focus:ring-ember-500 focus:outline-none cursor-pointer transition motion-reduce:transition-none"
            >
              <option value="">بدون صندوق</option>
              {(registers as { _id: string; name?: string }[]).map((r) => (
                <option key={r._id} value={r._id}>
                  {r.name ?? "صندوق"}
                </option>
              ))}
            </select>
            {registers.length === 0 && (
              <span className="text-xs text-stone-500 dark:text-stone-400">
                صندوقی ثبت نشده — فروش بدون صندوق ثبت می‌شود.
              </span>
            )}
          </>
        )}
        {menus.length > 1 && (
          <select
            aria-label="انتخاب منو"
            value={menuId}
            onChange={(e) => {
              setMenuId(e.target.value);
              setCart({});
              setPicks({});
              setPickerNotice(null);
            }}
            className="py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 focus:ring-2 focus:ring-ember-500 focus:outline-none cursor-pointer transition motion-reduce:transition-none"
          >
            {menus.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        {openShiftError && openShift && (
          <div className="w-full">
            <StaleNotice
              message="بروزرسانی شیفت انجام نشد؛ اطلاعات قبلی نمایش داده می‌شود."
              onRetry={() => dispatch(getOpenShift())}
            />
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2 space-y-4">
          <div className="relative">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجوی آیتم..."
              aria-label="جست‌وجوی آیتم"
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-700 dark:text-stone-200"
            />
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
          </div>

          {catalogState === "loading" ? (
            <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : catalogState === "error" ? (
            <ErrorState
              compact
              error={menuLastError}
              message={loadErrorMessage(menuError, "دریافت منو انجام نشد")}
              onRetry={reloadCatalog}
            />
          ) : catalogState === "empty" ? (
            <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
              آیتم موجودی پیدا نشد
            </p>
          ) : (
            <>
              {catalogState === "stale" && (
                <div className="mb-3">
                  <StaleNotice onRetry={reloadCatalog} />
                </div>
              )}
              <ul className="space-y-2">
              {catalog.map((item) => {
                const groups = item.optionGroups ?? [];
                const itemPicks = picks[item.id] ?? {};
                const selections = selectionsFromPicks(groups, itemPicks);
                const qty = cart[orderLineKey(item.id, selections)]?.qty ?? 0;
                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3 space-y-2"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          {item.categoryName} — {formatPrice(item.price)}
                        </p>
                      </div>
                      {qty > 0 ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            aria-label={`کم کردن ${item.name}`}
                            onClick={() => changeQty(item.id, selections, -1)}
                            className="w-9 h-9 grid place-items-center rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
                          >
                            <Minus size={16} />
                          </button>
                          <span className="w-6 text-center text-sm font-bold text-stone-900 dark:text-stone-100">
                            {qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`اضافه کردن ${item.name}`}
                            onClick={() => addToCart(item)}
                            className="w-9 h-9 grid place-items-center rounded-lg bg-ember-500 hover:bg-ember-600 text-white shadow-sm transition motion-reduce:transition-none cursor-pointer"
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`افزودن ${item.name} به سبد`}
                          onClick={() => addToCart(item)}
                          className="w-9 h-9 grid place-items-center rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer shrink-0"
                        >
                          <Plus size={16} />
                        </button>
                      )}
                    </div>
                    {groups.length > 0 && (
                      <div className="space-y-2">
                        {groups.map((group) => (
                          <fieldset key={group.name} className="space-y-1.5">
                            <legend className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300">
                              <span className="truncate">{group.name}</span>
                              {group.required ? (
                                <span className="shrink-0 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                                  الزامی
                                </span>
                              ) : (
                                <span className="shrink-0 text-[11px] font-normal text-stone-500 dark:text-stone-400">
                                  اختیاری
                                </span>
                              )}
                            </legend>
                            <div className="flex flex-wrap gap-1.5">
                              {group.options.map((option) => {
                                const active =
                                  itemPicks[group.name] === option.name;
                                return (
                                  <button
                                    key={option.name}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() =>
                                      pickOption(item.id, group.name, option.name)
                                    }
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition motion-reduce:transition-none cursor-pointer ${
                                      active
                                        ? "border-ember-500 bg-ember-500 text-white hover:bg-ember-600"
                                        : "border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 hover:text-ember-700 dark:hover:text-ember-200"
                                    }`}
                                  >
                                    <span className="max-w-32 truncate">
                                      {option.name}
                                    </span>
                                    {option.priceDelta !== 0 && (
                                      <span className="whitespace-nowrap opacity-80">
                                        {option.priceDelta > 0 ? "+" : ""}
                                        {formatPrice(option.priceDelta)}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </fieldset>
                        ))}
                        {pickerNotice?.itemId === item.id && (
                          <p
                            role="alert"
                            className="text-xs text-red-600 dark:text-red-400"
                          >
                            {pickerNotice.message}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              </ul>
            </>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
            <ShoppingCart size={20} className="text-ember-600 dark:text-ember-200" />
            سبد
          </h2>

          {lines.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              سبد خالی است
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {lines.map((line) => {
                const item = byId.get(line.menuItemId);
                if (!item) return null;
                const label = selectionsLabel(line.selections);
                return (
                  <li key={line.key} className="flex items-center gap-2">
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-stone-700 dark:text-stone-200">
                        {item.name} × {line.qty}
                      </span>
                      {label && (
                        <span className="block truncate text-xs text-stone-500 dark:text-stone-400">
                          {label}
                        </span>
                      )}
                    </span>
                    <span className="text-stone-600 dark:text-stone-300 shrink-0">
                      {formatPrice(
                        lineUnitPrice(
                          item.price,
                          item.optionGroups,
                          line.selections
                        ) * line.qty
                      )}
                    </span>
                    <button
                      type="button"
                      aria-label={`حذف ${item.name} از سبد`}
                      onClick={() => removeLine(line.key)}
                      className="w-9 h-9 grid place-items-center rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none cursor-pointer shrink-0"
                    >
                      <Trash2 size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="text-sm text-stone-700 dark:text-stone-200">
            جمع{discountCode.trim() ? " (پیش از تخفیف)" : ""}:{" "}
            <span className="font-bold text-stone-900 dark:text-stone-100">
              {formatPrice(total)}
            </span>
          </p>

          <input
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="نام مشتری"
            aria-label="نام مشتری"
            className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
          />

          <input
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="تلفن مشتری (برای اعتباری الزامی است)"
            aria-label="تلفن مشتری"
            dir="ltr"
            className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
          />

          {/*
            #197: optional promo code. The discount and total are the server's
            answer after the order is created; this form never computes them.
          */}
          <div>
            <label
              htmlFor="pos-discount-code"
              className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
            >
              کد تخفیف{" "}
              <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                (اختیاری)
              </span>
            </label>
            <input
              id="pos-discount-code"
              dir="ltr"
              maxLength={40}
              value={discountCode}
              onChange={(e) => setDiscountCode(e.target.value)}
              placeholder="مثلاً AVID10"
              className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
            />
          </div>

          <div
            role="radiogroup"
            aria-label="روش پرداخت"
            className="flex flex-wrap gap-2"
          >
            {PAYMENT_METHODS.map((m) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={paymentMethod === m.value}
                onClick={() =>
                  setPaymentMethod(paymentMethod === m.value && !isEmployee ? "" : m.value)
                }
                className={`px-4 py-2 text-sm rounded-xl border transition motion-reduce:transition-none cursor-pointer ${
                  paymentMethod === m.value
                    ? "border-ember-500 bg-ember-500/10 dark:bg-ember-500/20 text-ember-700 dark:text-ember-200 font-medium"
                    : "border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          {!isEmployee && (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              روش پرداخت برای مالک اختیاری است؛ برای کارمند الزامی است.
            </p>
          )}

          <select
            aria-label="نوع سفارش"
            value={orderType}
            onChange={(e) => setOrderType(e.target.value)}
            className="w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-700 dark:text-stone-200 cursor-pointer transition motion-reduce:transition-none"
          >
            <option value="">نوع سفارش...</option>
            {ORDER_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          {orderType === "dine_in" && (
            <input
              value={table}
              onChange={(e) => setTable(e.target.value)}
              placeholder="شماره میز"
              aria-label="شماره میز"
              className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
            />
          )}

          {formError && (
            <p role="alert" className="text-red-600 dark:text-red-400 text-sm">
              {formError}
            </p>
          )}

          <Button
            type="button"
            onClick={handleSubmit}
            disabled={orderPending}
            className="w-full"
          >
            {orderPending ? "لطفا صبر کنید..." : "ثبت سفارش"}
          </Button>
        </Card>
      </div>
    </div>
  );
}
