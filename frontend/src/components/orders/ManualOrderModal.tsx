"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import Modal from "@/components/Modal";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenus, getMenu } from "@/store/menu/action";
import {
  buildModalManualOrderBody,
  createManualOrder,
  MANUAL_ORDER_PAYMENT_METHODS,
  type ManualOrderPaymentMethod,
} from "@/store/order/action";
import { isEmployeeRole } from "@/store/user/role";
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

export default function ManualOrderModal({ open, onClose, onCreated }: Props) {
  const dispatch = useAppDispatch();
  const { menus: menusRaw, menu, pending: menuPending } = useAppSelector((s) => s.menu);
  const menus = menusRaw ?? [];
  const orderPending = useAppSelector((s) => s.order.pending);
  const userRole = useAppSelector((s) => s.user.user?.role);
  const isEmployee = isEmployeeRole(userRole);

  const [menuId, setMenuId] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [type, setType] = useState("dine_in");
  const [table, setTable] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");

  useEffect(() => {
    if (open) {
      dispatch(getMenus());
      setMenuId("");
      setQuantities({});
      setType("dine_in");
      setTable("");
      setCustomerName("");
      setCustomerPhone("");
      setNotes("");
      setPaymentMethod("");
    }
  }, [open, dispatch]);

  useEffect(() => {
    if (open && menuId) {
      dispatch(getMenu(menuId));
    }
  }, [open, menuId, dispatch]);

  const items = useMemo(() => {
    const out: { menuItemId: string; qty: number }[] = [];
    for (const cat of menu?.categories ?? []) {
      for (const it of cat.items ?? []) {
        const q = quantities[it.id] ?? 0;
        if (q > 0) out.push({ menuItemId: it.id, qty: q });
      }
    }
    return out;
  }, [menu, quantities]);

  const total = useMemo(() => {
    let sum = 0;
    for (const cat of menu?.categories ?? []) {
      for (const it of cat.items ?? []) {
        const q = quantities[it.id] ?? 0;
        if (q > 0) sum += (it.price || 0) * q;
      }
    }
    return sum;
  }, [menu, quantities]);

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
                {(cat.items ?? []).map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-2 flex-wrap text-sm"
                  >
                    <span className="text-stone-800 dark:text-stone-100 min-w-0 flex-1">
                      {it.name} — {formatPrice(it.price)}
                    </span>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setQuantities((prev) => ({
                            ...prev,
                            [it.id]: Math.max(0, (prev[it.id] ?? 0) - 1),
                          }))
                        }
                        className="w-9 h-9 grid place-items-center rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer shrink-0"
                        aria-label="کاهش"
                      >
                        <Minus size={16} />
                      </button>
                      <span className="min-w-[2rem] text-center tabular-nums text-stone-800 dark:text-stone-100">
                        {quantities[it.id] ?? 0}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setQuantities((prev) => ({
                            ...prev,
                            [it.id]: (prev[it.id] ?? 0) + 1,
                          }))
                        }
                        className="w-9 h-9 grid place-items-center rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer shrink-0"
                        aria-label="افزایش"
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={inputClasses}
          >
            <option value="dine_in">حضوری</option>
            <option value="takeaway">بیرون‌بر</option>
            <option value="delivery">ارسال</option>
          </select>
          <input
            placeholder="میز (اختیاری)"
            value={table}
            onChange={(e) => setTable(e.target.value)}
            className={inputClasses}
          />
          <input
            placeholder="نام مشتری"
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
            placeholder="تلفن مشتری (برای اعتباری الزامی)"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            className={inputClasses}
          />
          <input
            placeholder="یادداشت (اختیاری)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClasses}
          />
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-sm text-stone-600 dark:text-stone-300 min-w-0">
            مجموع: {formatPrice(total)}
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
