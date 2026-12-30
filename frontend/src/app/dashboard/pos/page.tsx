"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenu, getMenus } from "@/store/menu/action";
import {
  buildManualOrderBody,
  changeOrderStatus,
  createManualOrder,
  getOrder,
  lookupOrderCustomers,
  registerTender,
  type OrderLineSelection,
} from "@/store/order/action";
import {
  CUSTOMER_LOOKUP_DEBOUNCE_MS,
  buildCustomerLookupQuery,
  parseCustomerLookupResponse,
  type CustomerLookupRow,
} from "@/features/order/customer-lookup";
import {
  clearPayment,
  type OrderCreateResultType,
  type OrderTenderType,
  type TenderResultType,
} from "@/store/order/orderSlice";
import { getOpenShift } from "@/store/shift/action";
import { getCashRegisters } from "@/store/cashRegister/action";
import { getCurrentPlan } from "@/store/subscription/action";
import {
  featureGate,
  upgradeTargetForFeature,
} from "@/store/subscription/format";
import type { menuItemType } from "@/store/menu/menuSlice";
import { isEmployeeRole } from "@/store/user/role";
import { canUseCapability } from "@/features/employee/capabilities";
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
import {
  MANUAL_TENDER_METHODS,
  RECEIPT_LABELS_FA,
  RECEIPT_TONE_CLASS,
  TENDER_ERROR_MESSAGES,
  TENDER_METHOD_FA,
  allocateTenders,
  classifyTenderError,
  defaultTenderAmount,
  estimateOrderCharges,
  isTenderMethod,
  orderErrorInput,
  parseMoneyInput,
  parseTip,
  receiptLines,
  resolveFullTenderMethod,
  stableSubmitKey,
  withoutTenderRow,
  type ManualTenderMethod,
  type SubmitKey,
} from "@/features/order/payment";
import { completionSteps } from "@/features/order/flow";
import { summarizePosCart } from "@/features/order/pos-cart-summary";
import { countBadgeLabel } from "@/libs/shell";
import { cn } from "@/libs/utils";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifySuccess, notifyError, notifyWarning } from "@/libs/toast";
import { Button } from "@/components/Button";
import OfflineQueueBanner from "@/components/orders/OfflineQueueBanner";
import PosOrdersPanel from "@/components/orders/PosOrdersPanel";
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
  // Credit-payment prior-customer lookup runs on local state only: suggestions
  // must not disturb the shared `order.pending` used by the order board.
  const [customerSuggestions, setCustomerSuggestions] = useState<
    CustomerLookupRow[]
  >([]);
  const [customerLookupStatus, setCustomerLookupStatus] = useState<
    "idle" | "searching" | "ready" | "error"
  >("idle");
  const customerLookupRequestRef = useRef(0);
  // Holds the just-selected phone so its own state update does not reopen the
  // suggestions list; editing the field clears it again.
  const skipCustomerLookupRef = useRef<string | null>(null);
  const [notes, setNotes] = useState("");
  // Optional fields (name/phone/discount/tip/notes) and the charge estimate
  // live in one on-demand panel so the default sale surface stays lean.
  const [extrasOpen, setExtrasOpen] = useState(false);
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
  // Local create marker: the shared `order.pending` also flips on the order
  // panel's list/summary refreshes and must not disable order creation.
  const [creating, setCreating] = useState(false);
  // Bumped after a create/replay so the embedded order panel reloads.
  const [ordersVersion, setOrdersVersion] = useState(0);
  // Mobile-only view switch (below lg): which page section is shown. From lg
  // up both sections are always visible (CSS `lg:block` wins over the mobile
  // `hidden`), and the orders panel stays mounted either way so its
  // polling/live refresh never restarts on a switch.
  const [posView, setPosView] = useState<"order" | "orders">("order");
  // Mobile basket sheet (below lg): the cart card renders in-flow on desktop
  // and as a bottom sheet on the phone — one DOM node, one set of fields, so
  // typed customer details can never diverge between two copies of the form.
  const [cartOpen, setCartOpen] = useState(false);
  const cartSheetRef = useRef<HTMLDivElement>(null);
  const cartCloseRef = useRef<HTMLButtonElement>(null);
  const cartFabRef = useRef<HTMLButtonElement>(null);
  const closeCartSheet = useCallback(() => {
    setCartOpen(false);
    // The FAB unmounts while the sheet is open; focus it once it is back.
    requestAnimationFrame(() =>
      cartFabRef.current?.focus({ preventScroll: true })
    );
  }, []);

  useEffect(() => {
    if (!cartOpen) return;
    cartCloseRef.current?.focus({ preventScroll: true });
    // The page behind the sheet must not scroll with it: the dashboard
    // scroller is `main`, not the window `Modal` locks.
    const main = document.querySelector<HTMLElement>("[data-shell-main]");
    const prevOverflow = main?.style.overflow;
    if (main) main.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeCartSheet();
        return;
      }
      if (event.key !== "Tab") return;
      const container = cartSheetRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input:not([type="hidden"]), select, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    // Crossing to desktop turns the sheet back into the sticky card; an
    // open dialog state must not survive into that layout.
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onDesktop = () => {
      if (desktop.matches) setCartOpen(false);
    };
    desktop.addEventListener("change", onDesktop);
    return () => {
      document.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onDesktop);
      if (main) main.style.overflow = prevOverflow ?? "";
    };
  }, [cartOpen, closeCartSheet]);
  // Key of the last failed submit. A retry of the same body reuses it, so an
  // order the server may already have created is replayed, never duplicated.
  const pendingSubmitRef = useRef<{ key: string; fingerprint: string } | null>(
    null
  );

  // --- #312: the created order and its payment -----------------------------
  // The ticket is not thrown away on create any more: the order id is what the
  // tender/gateway calls need, and the receipt is the server's own breakdown.
  const [createdOrder, setCreatedOrder] =
    useState<OrderCreateResultType | null>(null);
  const [payment, setPayment] = useState<{
    paidAmount: number;
    remaining: number;
    isPaid: boolean;
    tenders: OrderTenderType[];
  } | null>(null);
  const [tipInput, setTipInput] = useState("");
  const [tenderMethod, setTenderMethod] =
    useState<ManualTenderMethod>("cash");
  const [tenderAmount, setTenderAmount] = useState("");
  // Draft split rows; each is one `POST /order/tender` on submit.
  const [tenderRows, setTenderRows] = useState<
    { id: number; method: ManualTenderMethod; amount: number }[]
  >([]);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  // One replay key per row, reused while that row's body is unchanged.
  const tenderKeysRef = useRef<Map<string, SubmitKey>>(new Map());
  const tenderRowSeqRef = useRef(1);
  const user = useAppSelector((state) => state.user.user);
  const canWriteOrders = canUseCapability(user, "orders:write");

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
  const ordersAllowed =
    canWriteOrders && (!planGated || ordersGate === "allowed");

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

  // One summary for the panel total and the floating basket: `itemCount`
  // (quantities summed) is the badge count, `lineCount` the rows, `total`
  // the money — the three can never disagree.
  const cartSummary = useMemo(
    () =>
      summarizePosCart(
        lines.map((line) => {
          const item = byId.get(line.menuItemId);
          return {
            qty: line.qty,
            unitPrice: item
              ? lineUnitPrice(item.price, item.optionGroups, line.selections)
              : 0,
          };
        })
      ),
    [lines, byId]
  );
  const total = cartSummary.total;
  const itemCount = cartSummary.itemCount;
  const cartBadge = countBadgeLabel(itemCount);

  /*
    #312 preview of the server's service charge / tax / tip. It is labelled as
    an estimate on purpose: only the created order's own numbers are truth.
  */
  const tipParsed = parseTip(tipInput);
  const estimate = estimateOrderCharges({
    net: total,
    serviceChargeRate: user?.serviceChargeRate,
    taxRate: user?.taxRate,
    tip: tipParsed.tip ?? 0,
  });
  const creditSelected = paymentMethod === "credit";

  // POS credit lookup: debounce the typed phone (or name) while the credit
  // method is active and the extras panel is open. Only the latest request may
  // update the list — an out-of-order answer is dropped by request id/active.
  // Clearing suggestions lives in the event handlers (phone edit, method
  // change, panel toggle, form reset), not in this effect body.
  useEffect(() => {
    if (!creditSelected || !extrasOpen) return;
    const query = buildCustomerLookupQuery(customerPhone);
    if (!query) return;
    if (skipCustomerLookupRef.current === query.search) return;
    const requestId = ++customerLookupRequestRef.current;
    let active = true;
    const timer = setTimeout(() => {
      setCustomerLookupStatus("searching");
      dispatch(lookupOrderCustomers(query.search))
        .unwrap()
        .then((payload) => {
          if (!active || customerLookupRequestRef.current !== requestId) {
            return;
          }
          setCustomerSuggestions(parseCustomerLookupResponse(payload));
          setCustomerLookupStatus("ready");
        })
        .catch(() => {
          if (!active || customerLookupRequestRef.current !== requestId) {
            return;
          }
          setCustomerSuggestions([]);
          setCustomerLookupStatus("error");
        });
    }, CUSTOMER_LOOKUP_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [creditSelected, extrasOpen, customerPhone, dispatch]);

  const resetCustomerLookup = () => {
    customerLookupRequestRef.current += 1;
    skipCustomerLookupRef.current = null;
    setCustomerSuggestions([]);
    setCustomerLookupStatus("idle");
  };

  /**
   * An explicit suggestion click is the cashier choosing this customer, so
   * both fields are replaced from the record rather than merged with a stale
   * typed name. The chosen phone is skipped by the effect so the list closes
   * and does not immediately re-open for the same value.
   */
  const selectCustomerSuggestion = (suggestion: CustomerLookupRow) => {
    customerLookupRequestRef.current += 1;
    skipCustomerLookupRef.current = suggestion.phone.trim();
    setCustomerPhone(suggestion.phone);
    setCustomerName(suggestion.name);
    setCustomerSuggestions([]);
    setCustomerLookupStatus("idle");
  };

  const extraOptionLabels = [
    customerName.trim() ? "نام مشتری" : null,
    customerPhone.trim() ? "تلفن مشتری" : null,
    discountCode.trim() ? "کد تخفیف" : null,
    tipInput.trim() ? "انعام" : null,
    notes.trim() ? "یادداشت" : null,
  ].filter((label): label is string => label !== null);
  const extraOptionCount = extraOptionLabels.length;
  const showEstimate =
    lines.length > 0 &&
    ((user?.serviceChargeRate ?? 0) > 0 ||
      (user?.taxRate ?? 0) > 0 ||
      (tipParsed.tip ?? 0) > 0);

  // The floating basket always shows the live state in one glance — items
  // and their جمع, an empty basket, or the created order awaiting payment —
  // and its accessible name carries the exact same numbers.
  const cartFabMode =
    createdOrder && payment
      ? "payment"
      : itemCount > 0
        ? "items"
        : "empty";
  const cartFabTitle =
    cartFabMode === "payment"
      ? payment?.isPaid
        ? "پرداخت سفارش تکمیل شد"
        : "پرداخت سفارش"
      : cartFabMode === "items"
        ? "سبد خرید"
        : "سبد خرید خالی است";
  const cartFabDetail =
    cartFabMode === "payment"
      ? payment?.isPaid
        ? `سفارش ${createdOrder?.orderNumber ?? ""}`
        : `مانده: ${formatPrice(payment?.remaining ?? 0)}`
      : cartFabMode === "items"
        ? `${formatNumber(itemCount)} قلم · ${formatPrice(total)}`
        : "برای ثبت سفارش، آیتمی اضافه کنید";
  const cartFabAriaLabel =
    cartFabMode === "payment"
      ? payment?.isPaid
        ? `پرداخت سفارش تکمیل شده است، سفارش ${createdOrder?.orderNumber ?? ""}`
        : `پرداخت سفارش، مانده قابل پرداخت ${formatPrice(payment?.remaining ?? 0)} — مشاهده جزئیات پرداخت`
      : cartFabMode === "items"
        ? `سبد خرید، ${formatNumber(itemCount)} قلم، جمع ${formatPrice(total)} — مشاهده سبد`
        : "سبد خرید خالی است";
  const tenderAllocation = allocateTenders(
    tenderRows,
    payment?.remaining ?? 0
  );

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
    setCartOpen(false);
    setCart({});
    setPicks({});
    setPickerNotice(null);
    setCustomerName("");
    setCustomerPhone("");
    resetCustomerLookup();
    setNotes("");
    setExtrasOpen(false);
    setPaymentMethod("");
    setDiscountCode("");
    setOrderType("");
    setTable("");
    setFormError(null);
    setCreatedOrder(null);
    setPayment(null);
    setTipInput("");
    setTenderMethod("cash");
    setTenderAmount("");
    setTenderRows([]);
    setPaymentBusy(false);
    setPaymentError(null);
    tenderKeysRef.current.clear();
    tenderRowSeqRef.current = 1;
    // The last tender must not leak into the next ticket.
    dispatch(clearPayment());
  };

  const handleSubmit = async () => {
    if (creating) return;
    if (orderType === "dine_in" && !table.trim()) {
      setFormError("برای سفارش سالن شماره میز الزامی است.");
      return;
    }
    if (tipParsed.error) {
      setFormError(tipParsed.error);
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
      notes,
      // Employee calls never carry a register — the server resolves it from
      // the caller's own open shift. Owner calls carry the picked one.
      cashRegisterId: isEmployee ? undefined : registerId || undefined,
      paymentMethod: paymentMethod || undefined,
      // #197: optional promo code; the builder trims it and drops a blank one.
      discountCode,
      // #309: optional tip; the builder validates and omits a zero one.
      tip: tipInput,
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

    setCreating(true);
    try {
      const res = await dispatch(
        createManualOrder({ ...body, idempotencyKey })
      ).unwrap();
      const envelope = res as { message?: string };
      const created = (res as { data?: OrderCreateResultType })?.data;
      notifySuccess(envelope?.message, "سفارش ثبت شد");
      pendingSubmitRef.current = null;
      setOrdersVersion((version) => version + 1);
      /*
        #312: keep the created order instead of resetting. Its id drives the
        tender/gateway calls and its own subtotal/serviceCharge/tax/tip/total
        are the receipt - the client never recomputes them. The cart is
        consumed so the same items cannot be submitted twice.
      */
      if (!created) {
        resetForm();
        return;
      }
      const paidAmount = created.paidAmount ?? 0;
      const remaining =
        created.remaining ?? Math.max(0, created.total - paidAmount);
      setCreatedOrder(created);
      setPayment({
        paidAmount,
        remaining,
        isPaid: created.isPaid ?? false,
        tenders: created.tenders ?? [],
      });
      setTenderMethod(resolveFullTenderMethod(paymentMethod));
      setTenderAmount(defaultTenderAmount(remaining));
      setCart({});
      setPicks({});
      setPickerNotice(null);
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
    } finally {
      setCreating(false);
    }
  };

  /** Add the current amount/method as one split row, if the sum still fits. */
  const addTenderRow = () => {
    if (!payment) return;
    const amount = parseMoneyInput(tenderAmount);
    if (amount === null || !Number.isInteger(amount) || amount <= 0) {
      setPaymentError("مبلغ پرداخت را وارد کنید.");
      return;
    }
    const id = tenderRowSeqRef.current++;
    const rows = [...tenderRows, { id, method: tenderMethod, amount }];
    const allocation = allocateTenders(rows, payment.remaining);
    if (!allocation.ok) {
      setPaymentError(allocation.error ?? "مبلغ معتبر نیست.");
      return;
    }
    setTenderRows(rows);
    setPaymentError(null);
    setTenderAmount(defaultTenderAmount(allocation.remaining));
  };

  const removeTenderRow = (id: number) => {
    tenderKeysRef.current.delete(String(id));
    const rows = tenderRows.filter((row) => row.id !== id);
    setTenderRows(rows);
    setTenderAmount(
      defaultTenderAmount(
        allocateTenders(rows, payment?.remaining ?? 0).remaining
      )
    );
  };

  /**
   * Submit the split rows in order. Each row is its own `POST /order/tender`
   * (the server validates each against the then-current remaining), and each
   * keeps one idempotency key while its body is unchanged - a retry after a
   * lost response is a server-side replay, never a second tender.
   */
  const submitTenders = async () => {
    if (!createdOrder || !payment || paymentBusy) return;
    const allocation = allocateTenders(tenderRows, payment.remaining);
    if (!allocation.ok) {
      setPaymentError(allocation.error ?? "مبلغ معتبر نیست.");
      return;
    }
    setPaymentBusy(true);
    setPaymentError(null);
    let paid = payment;
    try {
      for (const row of allocation.rows) {
        const rowKey = String(row.id);
        const fingerprint = `${createdOrder.id}|${row.method}|${row.amount}`;
        const nextKey = stableSubmitKey(
          tenderKeysRef.current.get(rowKey) ?? null,
          fingerprint,
          newIdempotencyKey
        );
        tenderKeysRef.current.set(rowKey, nextKey);
        const res = await dispatch(
          registerTender({
            orderId: createdOrder.id,
            method: row.method,
            amount: row.amount,
            idempotencyKey: nextKey.key,
          })
        ).unwrap();
        const data = (res as { data?: TenderResultType })?.data;
        if (data) {
          paid = {
            paidAmount: data.paidAmount,
            remaining: data.remaining,
            isPaid: data.isPaid,
            tenders: [
              ...paid.tenders.filter((t) => t.id !== data.tender.id),
              data.tender,
            ],
          };
          setPayment(paid);
        }
        /*
          The row's money is on the order now, so it leaves the draft. If a
          later row fails, the retry allocates only the unsucceeded rows
          against the remaining balance the server already reported - keeping
          it would re-allocate paid money and refuse with a false over-tender.
          Its idempotency key stays in the ref until the batch completes.
        */
        setTenderRows((rows) => withoutTenderRow(rows, row.id));
      }
      tenderKeysRef.current.clear();
      setTenderRows([]);
      setTenderAmount(defaultTenderAmount(paid.remaining));
      notifySuccess("پرداخت ثبت شد");
      // The tender answer is a projection; the detail payload is the full list.
      dispatch(getOrder(createdOrder.id));
    } catch (err) {
      // The failed row keeps its key: retrying the same body must replay.
      const kind = classifyTenderError(orderErrorInput(err));
      setPaymentError(TENDER_ERROR_MESSAGES[kind]);
      notifyError(err, TENDER_ERROR_MESSAGES[kind]);
      // The succeeded rows already shrank the balance; default the next row
      // to what is actually left instead of the stale amount.
      setTenderAmount(defaultTenderAmount(paid.remaining));
    } finally {
      setPaymentBusy(false);
    }
  };

  /**
   * One-click full payment: ONE tender for the whole remaining balance with
   * the preselected method, optionally followed by the full completion
   * sequence in the same action. A tender failure never proceeds to status
   * steps; a status failure after the money landed says so instead of
   * claiming success, and the cashier can retry «تکمیل سفارش» (the tender
   * step then auto-skips because the order is paid).
   */
  const payFullAndMaybeComplete = async (complete: boolean) => {
    if (!createdOrder || !payment || paymentBusy || creating) return;
    setPaymentBusy(true);
    setPaymentError(null);
    let paid = payment;
    let tenderLanded = false;
    try {
      if (payment.remaining > 0) {
        const fingerprint = `${createdOrder.id}|full|${tenderMethod}|${payment.remaining}`;
        const nextKey = stableSubmitKey(
          tenderKeysRef.current.get("full") ?? null,
          fingerprint,
          newIdempotencyKey
        );
        tenderKeysRef.current.set("full", nextKey);
        try {
          const res = await dispatch(
            registerTender({
              orderId: createdOrder.id,
              method: tenderMethod,
              amount: payment.remaining,
              idempotencyKey: nextKey.key,
            })
          ).unwrap();
          const data = (res as { data?: TenderResultType })?.data;
          if (data) {
            paid = {
              paidAmount: data.paidAmount,
              remaining: data.remaining,
              isPaid: data.isPaid,
              tenders: [
                ...paid.tenders.filter((t) => t.id !== data.tender.id),
                data.tender,
              ],
            };
            setPayment(paid);
          }
          tenderKeysRef.current.delete("full");
          tenderLanded = true;
        } catch (err) {
          const kind = classifyTenderError(orderErrorInput(err));
          const message = TENDER_ERROR_MESSAGES[kind];
          setPaymentError(message);
          notifyError(err, message);
          return;
        }
      }

      if (complete) {
        let completionError: unknown = null;
        let completionFailed = false;
        try {
          const res = await dispatch(getOrder(createdOrder.id)).unwrap();
          const freshStatus =
            (res as { data?: { status?: string } })?.data?.status ??
            createdOrder.status;
          const steps = completionSteps(freshStatus);
          if (steps.length === 0 && freshStatus !== "completed") {
            completionFailed = true;
          } else {
            for (const step of steps) {
              await dispatch(
                changeOrderStatus({ orderId: createdOrder.id, to: step })
              ).unwrap();
            }
          }
        } catch (err) {
          completionFailed = true;
          completionError = err;
        }
        if (completionFailed) {
          const message = tenderLanded
            ? "پرداخت ثبت شد اما تکمیل سفارش انجام نشد؛ دوباره تلاش کنید"
            : "تکمیل سفارش انجام نشد؛ دوباره تلاش کنید";
          setPaymentError(message);
          notifyError(completionError, message);
          setOrdersVersion((version) => version + 1);
          const refreshed = await dispatch(getOrder(createdOrder.id))
            .unwrap()
            .catch(() => null);
          const refreshedStatus = (
            refreshed as { data?: { status?: string } } | null
          )?.data?.status;
          if (refreshedStatus) {
            setCreatedOrder((prev) =>
              prev ? { ...prev, status: refreshedStatus } : prev
            );
          }
          return;
        }
        setCreatedOrder((prev) =>
          prev ? { ...prev, status: "completed" } : prev
        );
      }

      notifySuccess(
        complete ? "پرداخت و تکمیل سفارش انجام شد" : "پرداخت کامل ثبت شد"
      );
      setOrdersVersion((version) => version + 1);
      setTenderRows([]);
      const refreshed = await dispatch(getOrder(createdOrder.id))
        .unwrap()
        .catch(() => null);
      const refreshedData = (
        refreshed as { data?: OrderCreateResultType } | null
      )?.data;
      if (refreshedData) {
        if (refreshedData.status) {
          setCreatedOrder((prev) =>
            prev ? { ...prev, status: refreshedData.status } : prev
          );
        }
        if (
          typeof refreshedData.paidAmount === "number" &&
          typeof refreshedData.remaining === "number"
        ) {
          paid = {
            paidAmount: refreshedData.paidAmount,
            remaining: refreshedData.remaining,
            isPaid: refreshedData.isPaid ?? paid.isPaid,
            tenders: refreshedData.tenders ?? paid.tenders,
          };
          setPayment(paid);
        }
      }
    } finally {
      setPaymentBusy(false);
      setTenderAmount(defaultTenderAmount(paid.remaining));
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

  if (!canWriteOrders) {
    return (
      <div className="space-y-6">
        {pageTitle}
        <Card className="space-y-3">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            دسترسی ثبت سفارش برای این حساب فعال نیست. از مالک بخواهید دسترسی
            «ثبت و تغییر سفارش» را بدهد.
          </p>
        </Card>
      </div>
    );
  }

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

      {/* Below lg the two sections are one-at-a-time views; from lg up this
          switch is gone and both sections render side by side / stacked. */}
      <div
        role="group"
        aria-label="بخش‌های صفحه صندوق"
        className="lg:hidden flex gap-1 rounded-xl border border-stone-200 dark:border-white/10 bg-cream-50 dark:bg-night-800 p-1"
      >
        <button
          type="button"
          aria-pressed={posView === "order"}
          aria-controls="pos-order-section"
          onClick={() => setPosView("order")}
          className={`flex-1 min-h-11 rounded-lg px-3 text-sm font-semibold transition motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-ember-500/50 active:scale-[0.97] motion-reduce:active:scale-100 ${
            posView === "order"
              ? "bg-ember-500 text-white shadow-sm"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5"
          }`}
        >
          ثبت سفارش
        </button>
        <button
          type="button"
          aria-pressed={posView === "orders"}
          aria-controls="pos-orders-section"
          onClick={() => {
            setCartOpen(false);
            setPosView("orders");
          }}
          className={`flex-1 min-h-11 rounded-lg px-3 text-sm font-semibold transition motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-ember-500/50 active:scale-[0.97] motion-reduce:active:scale-100 ${
            posView === "orders"
              ? "bg-ember-500 text-white shadow-sm"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5"
          }`}
        >
          سفارش‌ها
        </button>
      </div>

      <OfflineQueueBanner
        refreshToken={queueVersion}
        onReplayed={() => setOrdersVersion((version) => version + 1)}
      />

      <div
        id="pos-order-section"
        className={posView === "order" ? "space-y-6" : "hidden space-y-6 lg:block"}
      >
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
              className="w-full sm:w-auto py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 focus:ring-2 focus:ring-ember-500 focus:outline-none cursor-pointer transition motion-reduce:transition-none"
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
            className="w-full sm:w-auto py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 focus:ring-2 focus:ring-ember-500 focus:outline-none cursor-pointer transition motion-reduce:transition-none"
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
          <div className="sticky top-3 z-10 bg-cream-50 dark:bg-night-800 pb-2 lg:relative lg:top-auto lg:pb-0">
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
                            className="w-11 h-11 sm:w-9 sm:h-9 grid place-items-center rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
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
                            className="w-11 h-11 sm:w-9 sm:h-9 grid place-items-center rounded-lg bg-ember-500 hover:bg-ember-600 text-white shadow-sm transition motion-reduce:transition-none cursor-pointer"
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`افزودن ${item.name} به سبد`}
                          onClick={() => addToCart(item)}
                          className="w-11 h-11 sm:w-9 sm:h-9 grid place-items-center rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer shrink-0"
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
                                    className={`inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition motion-reduce:transition-none cursor-pointer ${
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

        {/*
          One cart node, two presentations: below `lg` it is hidden in flow
          and becomes a bottom sheet while `cartOpen`; from `lg` the
          `lg:contents` wrapper drops out and the card itself is the sticky
          grid column. The backdrop closes only the phone presentation.
        */}
        <div id="pos-cart" className="contents">
          {cartOpen && (
            <div
              aria-hidden="true"
              onClick={closeCartSheet}
              className="lg:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
            />
          )}
          <div
            ref={cartSheetRef}
            role={cartOpen ? "dialog" : undefined}
            aria-modal={cartOpen || undefined}
            aria-label={
              cartOpen
                ? createdOrder && payment
                  ? "پرداخت سفارش"
                  : "سبد خرید"
                : undefined
            }
            className={
              cartOpen
                ? "fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-stone-200 dark:border-white/10 bg-sand-50 dark:bg-night-900 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-xl animate-[pos-cart-sheet-in_0.22s_ease-out] motion-reduce:animate-none lg:hidden"
                : "hidden lg:contents"
            }
          >
            <div className="relative mb-2 lg:hidden">
              <span
                aria-hidden="true"
                className="mx-auto block h-1.5 w-10 rounded-full bg-stone-300 dark:bg-white/20"
              />
              <button
                ref={cartCloseRef}
                type="button"
                onClick={closeCartSheet}
                aria-label={
                  createdOrder && payment
                    ? "بستن پرداخت سفارش"
                    : "بستن سبد خرید"
                }
                className="absolute -top-2 end-0 w-11 h-11 grid place-items-center rounded-lg text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500/50 active:scale-[0.97] motion-reduce:active:scale-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
          <Card padded={false} className="space-y-4 p-4 sm:p-6 lg:sticky lg:top-6">
          {createdOrder && payment ? (
            /*
              #312: the ticket is created; this panel is its payment. The
              receipt is the server's breakdown of the created order, and the
              tender rows are submitted one by one against the remaining
              balance the server reports back.
            */
            <>
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <CreditCard
                  size={20}
                  className="text-ember-600 dark:text-ember-200"
                />
                پرداخت سفارش
              </h2>

              <p className="text-sm text-stone-500 dark:text-stone-400">
                سفارش{" "}
                <span
                  dir="ltr"
                  className="font-bold text-stone-700 dark:text-stone-200"
                >
                  {createdOrder.orderNumber}
                </span>{" "}
                ثبت شد؛ پرداخت را تکمیل کنید.
              </p>

              <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3 space-y-1 text-sm">
                {receiptLines({
                  subtotal: createdOrder.subtotal,
                  discount: createdOrder.discount,
                  serviceCharge: createdOrder.serviceCharge,
                  tax: createdOrder.tax,
                  tip: createdOrder.tip,
                  total: createdOrder.total,
                  paidAmount: payment.paidAmount,
                  remaining: payment.remaining,
                  isPaid: payment.isPaid,
                }).map((line) => (
                  <div
                    key={line.key}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="text-stone-500 dark:text-stone-400">
                      {RECEIPT_LABELS_FA[line.key]}
                    </span>
                    <span className={RECEIPT_TONE_CLASS[line.tone]}>
                      {formatPrice(line.amount)}
                    </span>
                  </div>
                ))}
              </div>

              {payment.tenders.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    پرداخت‌های ثبت‌شده
                  </p>
                  <ul className="space-y-1 text-sm">
                    {payment.tenders.map((tender, index) => (
                      <li
                        key={tender.id || index}
                        className="flex items-center justify-between gap-2 text-stone-600 dark:text-stone-300"
                      >
                        <span>
                          {isTenderMethod(tender.method)
                            ? TENDER_METHOD_FA[tender.method]
                            : tender.method}
                        </span>
                        <span>{formatPrice(tender.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {payment.isPaid ? (
                <>
                  <p className="flex items-center gap-2 text-sm font-medium text-green-600 dark:text-green-400">
                    <CheckCircle2 size={16} className="shrink-0" />
                    این سفارش کاملاً پرداخت شده است.
                  </p>
                  {createdOrder.status !== "completed" &&
                    createdOrder.status !== "cancelled" && (
                      <Button
                        type="button"
                        onClick={() => payFullAndMaybeComplete(true)}
                        disabled={paymentBusy || creating}
                        className="w-full min-h-11"
                      >
                        {paymentBusy ? "لطفا صبر کنید..." : "تکمیل سفارش"}
                      </Button>
                    )}
                </>
              ) : (
                <>
                  <div
                    role="radiogroup"
                    aria-label="روش پرداخت"
                    className="flex flex-wrap gap-2"
                  >
                    {MANUAL_TENDER_METHODS.map((method) => (
                      <button
                        key={method}
                        type="button"
                        role="radio"
                        aria-checked={tenderMethod === method}
                        onClick={() => setTenderMethod(method)}
                        disabled={paymentBusy}
                        className={`px-4 py-2 text-sm rounded-xl border transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          tenderMethod === method
                            ? "border-ember-500 bg-ember-500/10 dark:bg-ember-500/20 text-ember-700 dark:text-ember-200 font-medium"
                            : "border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500"
                        }`}
                      >
                        {TENDER_METHOD_FA[method]}
                      </button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    onClick={() => payFullAndMaybeComplete(false)}
                    disabled={paymentBusy || creating}
                    className="w-full min-h-11"
                  >
                    {paymentBusy
                      ? "لطفا صبر کنید..."
                      : `پرداخت کامل ${formatPrice(payment.remaining)}`}
                  </Button>
                  {createdOrder.status !== "completed" &&
                    createdOrder.status !== "cancelled" && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => payFullAndMaybeComplete(true)}
                        disabled={paymentBusy || creating}
                        className="w-full min-h-11"
                      >
                        {paymentBusy
                          ? "لطفا صبر کنید..."
                          : "پرداخت کامل و تکمیل سفارش"}
                      </Button>
                    )}
                </>
              )}

              {paymentError && (
                <p
                  role="alert"
                  className="text-sm text-red-600 dark:text-red-400"
                >
                  {paymentError}
                </p>
              )}

              {!payment.isPaid && (
                <details className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3">
                  <summary className="flex min-h-11 cursor-pointer items-center rounded-lg text-sm font-medium text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-ember-500/50">
                    پرداخت چندمرحله‌ای (تقسیم مبلغ)
                  </summary>
                  <div className="space-y-3 pt-3">
                    <div className="flex flex-wrap items-end gap-2">
                      <input
                        value={tenderAmount}
                        onChange={(e) => setTenderAmount(e.target.value)}
                        placeholder="مبلغ پرداخت"
                        aria-label="مبلغ پرداخت"
                        inputMode="numeric"
                        dir="ltr"
                        disabled={paymentBusy}
                        className="flex-1 min-w-40 py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={addTenderRow}
                        disabled={paymentBusy}
                      >
                        افزودن ردیف
                      </Button>
                    </div>

                    {tenderRows.length > 0 && (
                      <>
                        <ul className="space-y-1">
                          {tenderRows.map((row) => (
                            <li
                              key={row.id}
                              className="flex items-center gap-2 text-sm"
                            >
                              <span className="flex-1 min-w-0 truncate text-stone-700 dark:text-stone-200">
                                {TENDER_METHOD_FA[row.method]} —{" "}
                                {formatPrice(row.amount)}
                              </span>
                              <button
                                type="button"
                                aria-label="حذف ردیف پرداخت"
                                onClick={() => removeTenderRow(row.id)}
                                disabled={paymentBusy}
                                className="w-9 h-9 grid place-items-center rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-50"
                              >
                                <Trash2 size={14} />
                              </button>
                            </li>
                          ))}
                        </ul>
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          جمع ردیف‌ها:{" "}
                          {formatPrice(tenderAllocation.allocated)} — مانده پس
                          از پرداخت: {formatPrice(tenderAllocation.remaining)}
                        </p>
                      </>
                    )}

                    <Button
                      type="button"
                      onClick={submitTenders}
                      disabled={paymentBusy || tenderRows.length === 0}
                      className="w-full"
                    >
                      {paymentBusy ? "لطفا صبر کنید..." : "ثبت پرداخت"}
                    </Button>
                  </div>
                </details>
              )}

              <Button
                type="button"
                variant="outline"
                onClick={resetForm}
                disabled={paymentBusy}
                className="w-full"
              >
                سفارش جدید
              </Button>
            </>
          ) : (
            <>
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
                        {item.name}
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
                    {/* Quantity stepper: minus at qty 1 removes the line,
                        so the basket is fully editable from this sheet. */}
                    <span className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={
                          line.qty === 1
                            ? `حذف ${item.name} از سبد`
                            : `کم کردن ${item.name}`
                        }
                        onClick={() =>
                          changeQty(line.menuItemId, line.selections, -1)
                        }
                        className="w-9 h-9 grid place-items-center rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-5 text-center text-sm font-bold text-stone-900 dark:text-stone-100">
                        {formatNumber(line.qty)}
                      </span>
                      <button
                        type="button"
                        aria-label={`اضافه کردن ${item.name} به سبد`}
                        onClick={() =>
                          changeQty(line.menuItemId, line.selections, 1)
                        }
                        className="w-9 h-9 grid place-items-center rounded-lg bg-ember-500 hover:bg-ember-600 text-white shadow-sm transition motion-reduce:transition-none cursor-pointer"
                      >
                        <Plus size={14} />
                      </button>
                    </span>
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

          {showEstimate && (
            <p className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span>مبلغ قابل پرداخت (تقریبی)</span>
              <span className="font-semibold text-stone-700 dark:text-stone-200">
                {formatPrice(estimate.total)}
              </span>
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
                onClick={() => {
                  const next =
                    paymentMethod === m.value && !isEmployee ? "" : m.value;
                  if (next !== paymentMethod) resetCustomerLookup();
                  setPaymentMethod(next);
                  // Credit sales require the customer phone, so open the
                  // optional panel right where the phone field lives.
                  if (next === "credit") setExtrasOpen(true);
                }}
                className={`min-h-11 px-4 py-2 text-sm rounded-xl border transition motion-reduce:transition-none cursor-pointer ${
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

          {/*
            Name, phone, discount code, tip, notes and the estimate breakdown
            are optional, so they stay behind one clearly labelled toggle. The
            panel stays mounted (hidden) so toggling never drops typed input,
            and the summary badge tells the cashier something is set while it
            is collapsed.
          */}
          <div className="space-y-2">
            <button
              type="button"
              id="pos-extras-toggle"
              aria-expanded={extrasOpen}
              aria-controls="pos-extras-panel"
              onClick={() => {
                if (extrasOpen) resetCustomerLookup();
                setExtrasOpen((open) => !open);
              }}
              className="w-full flex items-start justify-between gap-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 px-3 py-2.5 text-start transition-colors motion-reduce:transition-none hover:border-ember-500 focus:outline-none focus:ring-2 focus:ring-ember-500/50 cursor-pointer"
            >
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">
                    گزینه‌های بیشتر
                  </span>
                  {extraOptionCount > 0 && (
                    <span
                      title={extraOptionLabels.join("، ")}
                      className="inline-flex items-center rounded-full border border-ember-500/30 bg-ember-100 dark:bg-ember-500/15 px-2 py-0.5 text-[11px] font-medium text-ember-700 dark:text-ember-100"
                    >
                      {formatNumber(extraOptionCount)} مورد تنظیم شده
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">
                  نام مشتری، تلفن، کد تخفیف، انعام و یادداشت
                </span>
              </span>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={`mt-0.5 shrink-0 text-stone-500 dark:text-stone-400 transition-transform motion-reduce:transition-none ${
                  extrasOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            <div
              id="pos-extras-panel"
              role="region"
              aria-labelledby="pos-extras-toggle"
              hidden={!extrasOpen}
              className="space-y-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3"
            >
              <div>
                <label
                  htmlFor="pos-customer-name"
                  className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
                >
                  نام مشتری{" "}
                  <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                    (اختیاری)
                  </span>
                </label>
                <input
                  id="pos-customer-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="نام مشتری (اختیاری)"
                  aria-label="نام مشتری (اختیاری)"
                  className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
                />
              </div>

              <div>
                <label
                  htmlFor="pos-customer-phone"
                  className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
                >
                  تلفن مشتری{" "}
                  {creditSelected ? (
                    <span className="text-xs font-normal text-amber-700 dark:text-amber-300">
                      (برای اعتباری الزامی است)
                    </span>
                  ) : (
                    <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                      (اختیاری)
                    </span>
                  )}
                </label>
                <input
                  id="pos-customer-phone"
                  value={customerPhone}
                  onChange={(e) => {
                    resetCustomerLookup();
                    setCustomerPhone(e.target.value);
                  }}
                  placeholder="تلفن مشتری"
                  aria-label="تلفن مشتری"
                  aria-required={creditSelected}
                  aria-describedby={
                    creditSelected ? "pos-phone-credit-hint" : undefined
                  }
                  dir="ltr"
                  className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
                />
                {creditSelected && (
                  <p
                    id="pos-phone-credit-hint"
                    className="mt-1 text-xs text-amber-700 dark:text-amber-300"
                  >
                    برای فروش اعتباری، شماره تلفن مشتری الزامی است.
                  </p>
                )}
                {creditSelected && (
                  <div className="mt-2 space-y-1" aria-live="polite">
                    {customerLookupStatus === "searching" && (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        در حال جست‌وجوی مشتری قبلی...
                      </p>
                    )}
                    {customerLookupStatus === "error" && (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        جست‌وجوی مشتری انجام نشد؛ شماره را دستی وارد کنید.
                      </p>
                    )}
                    {customerLookupStatus === "ready" &&
                      customerSuggestions.length === 0 && (
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          مشتری قبلی با این شماره پیدا نشد.
                        </p>
                      )}
                    {customerSuggestions.length > 0 && (
                      <ul
                        aria-label="مشتریان قبلی"
                        className="max-h-44 overflow-y-auto rounded-lg border border-stone-200 dark:border-white/10 bg-sand-50 dark:bg-night-900/40 divide-y divide-stone-200 dark:divide-white/10"
                      >
                        {customerSuggestions.map((suggestion) => (
                          <li key={suggestion.id}>
                            <button
                              type="button"
                              onClick={() =>
                                selectCustomerSuggestion(suggestion)
                              }
                              className="w-full min-h-9 flex items-center justify-between gap-2 px-2.5 py-2 text-start transition-colors motion-reduce:transition-none hover:bg-ember-500/10 dark:hover:bg-ember-500/15 focus:outline-none focus:ring-2 focus:ring-ember-500/50 cursor-pointer"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm text-stone-800 dark:text-stone-100">
                                  {suggestion.name || "بدون نام"}
                                </span>
                                <span
                                  dir="ltr"
                                  className="block text-xs text-stone-500 dark:text-stone-400"
                                >
                                  {suggestion.phone}
                                </span>
                              </span>
                              <span className="shrink-0 text-xs font-medium text-ember-700 dark:text-ember-200">
                                انتخاب
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {/*
                #197: optional promo code. The discount and total are the
                server's answer after the order is created; this form never
                computes them.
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

              {/*
                #309/#312: the only money field the cashier sends. Blank or
                zero is omitted; the server computes service charge and tax
                from the tenant rates and folds the tip into the total.
              */}
              <div>
                <label
                  htmlFor="pos-tip"
                  className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
                >
                  انعام{" "}
                  <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                    (اختیاری)
                  </span>
                </label>
                <input
                  id="pos-tip"
                  value={tipInput}
                  onChange={(e) => setTipInput(e.target.value)}
                  placeholder="انعام (اختیاری)"
                  aria-label="مبلغ انعام"
                  inputMode="numeric"
                  dir="ltr"
                  className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
                />
                {tipParsed.error && (
                  <p
                    role="alert"
                    className="mt-1 text-xs text-red-600 dark:text-red-400"
                  >
                    {tipParsed.error}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="pos-notes"
                  className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
                >
                  یادداشت{" "}
                  <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                    (اختیاری)
                  </span>
                </label>
                <input
                  id="pos-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="یادداشت (اختیاری)"
                  aria-label="یادداشت سفارش (اختیاری)"
                  maxLength={500}
                  className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-700 dark:text-stone-200"
                />
              </div>

              {/*
                The pre-create preview of the server formula. Labelled تقریبی
                on purpose: the created order's own serviceCharge/tax/tip
                replace it.
              */}
              {showEstimate && (
                <div className="space-y-1 rounded-lg bg-sand-50 dark:bg-night-900/40 p-3 text-xs text-stone-500 dark:text-stone-400">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      حق سرویس (
                      {formatNumber((user?.serviceChargeRate ?? 0) / 100)}٪)
                    </span>
                    <span>{formatPrice(estimate.serviceCharge)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      مالیات ({formatNumber((user?.taxRate ?? 0) / 100)}٪)
                    </span>
                    <span>{formatPrice(estimate.tax)}</span>
                  </div>
                  {estimate.tip > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span>انعام</span>
                      <span>{formatPrice(estimate.tip)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 font-semibold text-stone-700 dark:text-stone-200">
                    <span>مبلغ قابل پرداخت (تقریبی)</span>
                    <span>{formatPrice(estimate.total)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-red-600 dark:text-red-400 text-sm">
              {formError}
            </p>
          )}

          <Button
            type="button"
            onClick={handleSubmit}
            disabled={creating}
            className="w-full"
          >
            {creating ? "لطفا صبر کنید..." : "ثبت سفارش"}
          </Button>
            </>
          )}
          </Card>
          </div>
        </div>
      </div>

      {/*
        Clearance for the floating basket: it always floats above the
        catalog on the phone, so the page end needs the same reserve the
        tab bar gets — otherwise the last item parks under it at full
        scroll. Desktop (`lg:`) has neither bar here.
      */}
      <div aria-hidden="true" className="h-20 lg:hidden" />

      {/*
        The floating basket (phone only): fixed above the tab bar, always
        mounted in the order view, and the single entry point to the sheet
        above. Its size never changes between states — only colour and
        copy do — so adding the first item never shifts anything.
      */}
      {!cartOpen && (
        <button
          ref={cartFabRef}
          type="button"
          onClick={() => setCartOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={cartOpen}
          aria-controls="pos-cart"
          aria-label={cartFabAriaLabel}
          className={cn(
            "lg:hidden fixed inset-x-3 sm:inset-x-4 bottom-[calc(4.25rem_+_env(safe-area-inset-bottom))] z-40 mx-auto max-w-md min-h-14 flex items-center gap-3 rounded-full px-4 py-2 shadow-lg transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500/50 active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer",
            cartFabMode === "empty"
              ? "bg-cream-50 dark:bg-night-800 text-stone-600 dark:text-stone-300 border border-stone-300 dark:border-white/10 hover:border-ember-500"
              : "bg-ember-500 hover:bg-ember-600 text-white border border-ember-600/30 dark:border-white/10"
          )}
        >
          <span className="relative shrink-0">
            {cartFabMode === "payment" ? (
              payment?.isPaid ? (
                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
              ) : (
                <CreditCard className="w-6 h-6" aria-hidden="true" />
              )
            ) : (
              <ShoppingCart
                className={cn(
                  "w-6 h-6",
                  cartFabMode === "empty" && "opacity-60"
                )}
                aria-hidden="true"
              />
            )}
            {cartFabMode === "items" && cartBadge && (
              <span
                key={itemCount}
                aria-hidden="true"
                className="absolute -top-2 -end-2.5 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-cream-50 text-ember-700 text-[11px] font-bold leading-none animate-[pos-cart-badge-pop_0.22s_ease-out] motion-reduce:animate-none"
              >
                {cartBadge}
              </span>
            )}
          </span>
          <span className="flex-1 min-w-0 text-start">
            <span className="block truncate text-sm font-semibold leading-tight">
              {cartFabTitle}
            </span>
            <span
              className={cn(
                "block truncate text-xs leading-tight",
                cartFabMode === "empty"
                  ? "text-stone-500 dark:text-stone-400"
                  : "text-ember-100"
              )}
            >
              {cartFabDetail}
            </span>
          </span>
          <ChevronUp className="w-5 h-5 shrink-0" aria-hidden="true" />
        </button>
      )}
      </div>

      <div
        id="pos-orders-section"
        className={posView === "orders" ? "block" : "hidden lg:block"}
      >
        <PosOrdersPanel refreshToken={ordersVersion} />
      </div>
    </div>
  );
}
