"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import Modal from "@/components/Modal";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenus, getMenu } from "@/store/menu/action";
import {
  buildModalManualOrderBody,
  createManualOrder,
  MANUAL_ORDER_PAYMENT_METHODS,
  type ManualOrderLine,
  type ManualOrderPaymentMethod,
  type OrderLineSelection,
} from "@/store/order/action";
import type { menuItemType } from "@/store/menu/menuSlice";
import { isEmployeeRole } from "@/store/user/role";
import {
  lineUnitPrice,
  orderLineKey,
  selectionsFromPicks,
  selectionsLabel,
  validateLineSelections,
} from "@/features/order/line-options";
import { formatPrice } from "@/libs/price";
import { notifySuccess, notifyError } from "@/libs/toast";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

const inputClasses =
  "py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100";

const paymentLabels: Record<ManualOrderPaymentMethod, string> = {
  cash: "نقدی",
  card: "کارت",
  credit: "اعتباری",
};

/** One drafted order line: an item plus its canonical option picks. */
type DraftLine = {
  key: string;
  menuItemId: string;
  qty: number;
  selections: OrderLineSelection[];
};

export default function ManualOrderModal({ open, onClose, onCreated }: Props) {
  const dispatch = useAppDispatch();
  const { menus: menusRaw, menu, pending: menuPending } = useAppSelector((s) => s.menu);
  const menus = menusRaw ?? [];
  const orderPending = useAppSelector((s) => s.order.pending);
  const userRole = useAppSelector((s) => s.user.user?.role);
  const isEmployee = isEmployeeRole(userRole);

  const [menuId, setMenuId] = useState("");
  const [lines, setLines] = useState<Record<string, DraftLine>>({});
  // Pending single-select picks per item, group name → option name.
  const [picks, setPicks] = useState<Record<string, Record<string, string>>>({});
  const [notice, setNotice] = useState<{
    itemId: string;
    message: string;
  } | null>(null);
  const [type, setType] = useState("dine_in");
  const [table, setTable] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [discountCode, setDiscountCode] = useState("");

  useEffect(() => {
    if (open) {
      dispatch(getMenus());
      setMenuId("");
      setLines({});
      setPicks({});
      setNotice(null);
      setType("dine_in");
      setTable("");
      setCustomerName("");
      setCustomerPhone("");
      setNotes("");
      setPaymentMethod("");
      setDiscountCode("");
    }
  }, [open, dispatch]);

  useEffect(() => {
    if (open && menuId) {
      dispatch(getMenu(menuId));
    }
  }, [open, menuId, dispatch]);

  const itemById = useMemo(() => {
    const map = new Map<string, menuItemType>();
    for (const cat of menu?.categories ?? [])
      for (const it of cat.items ?? []) map.set(it.id, it);
    return map;
  }, [menu]);

  const draftLines = useMemo(
    () => Object.values(lines).filter((line) => line.qty > 0),
    [lines]
  );

  const items = useMemo<ManualOrderLine[]>(
    () =>
      draftLines.map((line) => {
        const item = itemById.get(line.menuItemId);
        return {
          menuItemId: line.menuItemId,
          qty: line.qty,
          selections: line.selections,
          // Enforce the backend's own option rules before the request. An
          // item from another menu is left unvalidated (the server answers
          // `order.item_not_found`, the honest error).
          ...(item ? { optionGroups: item.optionGroups ?? [] } : {}),
        };
      }),
    [draftLines, itemById]
  );

  const total = useMemo(
    () =>
      draftLines.reduce((sum, line) => {
        const item = itemById.get(line.menuItemId);
        return (
          sum +
          (item
            ? lineUnitPrice(item.price, item.optionGroups, line.selections)
            : 0) *
            line.qty
        );
      }, 0),
    [draftLines, itemById]
  );

  const changeLine = (
    menuItemId: string,
    selections: OrderLineSelection[],
    delta: number
  ) => {
    const key = orderLineKey(menuItemId, selections);
    setLines((prev) => {
      const nextQty = (prev[key]?.qty ?? 0) + delta;
      if (nextQty <= 0) {
        const rest = { ...prev };
        delete rest[key];
        return rest;
      }
      return { ...prev, [key]: { key, menuItemId, qty: nextQty, selections } };
    });
  };

  const removeLine = (key: string) =>
    setLines((prev) => {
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
    setNotice(null);
  };

  /**
   * Adds one of the item's currently picked configuration. Required groups
   * are checked here first, so the backend's 400 is never the first feedback.
   */
  const addLine = (item: menuItemType) => {
    const groups = item.optionGroups ?? [];
    const selections = selectionsFromPicks(groups, picks[item.id]);
    if (groups.length > 0) {
      const invalid = validateLineSelections(groups, selections);
      if (invalid) {
        setNotice({ itemId: item.id, message: invalid });
        return;
      }
    }
    setNotice(null);
    changeLine(item.id, selections, 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!menuId || items.length === 0) return;
    const built = buildModalManualOrderBody(
      {
        menuId,
        items,
        type,
        table,
        customerName,
        customerPhone,
        notes,
        paymentMethod,
        discountCode,
      },
      isEmployee
    );
    if (!built.body) {
      notifyError(built.error ?? "ثبت سفارش انجام نشد.");
      return;
    }
    try {
      const res = await dispatch(createManualOrder(built.body)).unwrap();
      notifySuccess(res.message, "سفارش دستی ثبت شد");
      onCreated();
      onClose();
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="افزودن سفارش دستی"
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300">
            منو
          </label>
          <select
            aria-label="منو"
            value={menuId}
            onChange={(e) => setMenuId(e.target.value)}
            className={`w-full ${inputClasses}`}
          >
            <option value="">انتخاب منو</option>
            {menus.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        {menu && (
          <div className="space-y-2 max-h-64 overflow-y-auto border border-stone-200 dark:border-white/10 rounded-xl p-3">
            {(menu.categories ?? []).map((cat) => (
              <div key={cat.id} className="space-y-1">
                <div className="text-sm font-semibold text-stone-700 dark:text-stone-300">
                  {cat.name}
                </div>
                {(cat.items ?? []).map((it) => {
                  const groups = it.optionGroups ?? [];
                  const itemPicks = picks[it.id] ?? {};
                  const selections = selectionsFromPicks(groups, itemPicks);
                  const qty = lines[orderLineKey(it.id, selections)]?.qty ?? 0;
                  return (
                    <div key={it.id} className="space-y-2 py-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap text-sm">
                        <span className="text-stone-800 dark:text-stone-100 min-w-0 flex-1">
                          {it.name} — {formatPrice(it.price)}
                        </span>
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              changeLine(it.id, selections, -1)
                            }
                            className="w-9 h-9 grid place-items-center rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer shrink-0"
                            aria-label="کاهش"
                          >
                            <Minus size={16} />
                          </button>
                          <span className="min-w-[2rem] text-center tabular-nums text-stone-800 dark:text-stone-100">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => addLine(it)}
                            className="w-9 h-9 grid place-items-center rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer shrink-0"
                            aria-label="افزایش"
                          >
                            <Plus size={16} />
                          </button>
                        </div>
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
                                        pickOption(
                                          it.id,
                                          group.name,
                                          option.name
                                        )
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
                          {notice?.itemId === it.id && (
                            <p
                              role="alert"
                              className="text-xs text-red-600 dark:text-red-400"
                            >
                              {notice.message}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {draftLines.length > 0 && (
          <ul className="space-y-1 text-sm">
            {draftLines.map((line) => {
              const item = itemById.get(line.menuItemId);
              const label = selectionsLabel(line.selections);
              return (
                <li key={line.key} className="flex items-center gap-2">
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-stone-800 dark:text-stone-100">
                      {item?.name ?? "آیتم"} × {line.qty}
                    </span>
                    {label && (
                      <span className="block truncate text-xs text-stone-500 dark:text-stone-400">
                        {label}
                      </span>
                    )}
                  </span>
                  <span className="text-stone-600 dark:text-stone-300 shrink-0">
                    {formatPrice(
                      item
                        ? lineUnitPrice(
                            item.price,
                            item.optionGroups,
                            line.selections
                          ) * line.qty
                        : 0
                    )}
                  </span>
                  <button
                    type="button"
                    aria-label={`حذف ${item?.name ?? "آیتم"} از سفارش`}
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            aria-label="نوع سفارش"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={inputClasses}
          >
            <option value="dine_in">حضوری</option>
            <option value="takeaway">بیرون‌بر</option>
            <option value="delivery">ارسال</option>
          </select>
          <input
            aria-label="میز"
            placeholder="میز (اختیاری)"
            value={table}
            onChange={(e) => setTable(e.target.value)}
            className={inputClasses}
          />
          <input
            aria-label="نام مشتری (اختیاری)"
            placeholder="نام مشتری (اختیاری)"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className={inputClasses}
          />
        </div>

        {isEmployee && (
          <div>
            <label
              htmlFor="manual-payment-method"
              className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
            >
              روش پرداخت <span className="text-red-500">*</span>
            </label>
            <select
              id="manual-payment-method"
              aria-required
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className={`w-full ${inputClasses}`}
            >
              <option value="">انتخاب روش پرداخت</option>
              {MANUAL_ORDER_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {paymentLabels[method]}
                </option>
              ))}
            </select>
            {!paymentMethod && (
              <p className="mt-1 text-xs text-red-500">
                روش پرداخت را انتخاب کن.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            aria-label="تلفن مشتری"
            placeholder="تلفن مشتری (برای اعتباری الزامی)"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            className={inputClasses}
          />
          <input
            aria-label="یادداشت"
            placeholder="یادداشت (اختیاری)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClasses}
          />
        </div>

        {/*
          #197: optional promo code. The discount and total are the server's
          answer after the order is created; this form never computes them.
        */}
        <div>
          <label
            htmlFor="manual-discount-code"
            className="block text-sm font-medium mb-1 text-stone-700 dark:text-stone-300"
          >
            کد تخفیف{" "}
            <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
              (اختیاری)
            </span>
          </label>
          <input
            id="manual-discount-code"
            dir="ltr"
            maxLength={40}
            value={discountCode}
            onChange={(e) => setDiscountCode(e.target.value)}
            placeholder="مثلاً AVID10"
            className={`w-full ${inputClasses}`}
          />
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-sm text-stone-600 dark:text-stone-300 min-w-0">
            مجموع{discountCode.trim() ? " (پیش از تخفیف)" : ""}:{" "}
            {formatPrice(total)}
          </span>
          <Button
            type="submit"
            disabled={orderPending || menuPending || !menuId || items.length === 0}
          >
            {orderPending ? "در حال ثبت..." : "ثبت سفارش"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
