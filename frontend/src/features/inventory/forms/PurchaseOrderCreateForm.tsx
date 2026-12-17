"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getInventoryItems } from "@/store/inventory/action";
import { getSuppliers } from "@/store/supplier/action";
import { createPurchaseOrder } from "@/store/purchaseOrder/action";
import { supplierListParams } from "../suppliers";
import {
  buildCreatePurchaseOrderBody,
  poDraftLineTotal,
  poDraftTotal,
  type PurchaseOrderDraftLine,
} from "../purchases";
import {
  naturalUnitForBase,
  unitOptionsForBase,
} from "../stock";
import { formatPrice } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";

const inputClass =
  "w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";
const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";
const errorClass = "text-red-500 text-xs";

const emptyLine = (): PurchaseOrderDraftLine => ({
  itemId: "",
  qty: "",
  unit: "",
  unitPrice: "",
});

/**
 * Draft purchase order (#204): supplier, at least one item line with the
 * ordered unit and the price per unit, optional notes.
 *
 * Deliberate deviation from the RHF+zod convention (frontend/AGENTS.md §4):
 * the line rows are dynamic and every rule plus the exact request body lives
 * in the pure, vitest-covered helpers in `../purchases`; wrapping the same
 * rules in a second zod schema would duplicate them without a DOM test to
 * prove the wiring. Fixed header fields stay plain controlled inputs.
 */
export function PurchaseOrderCreateForm({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.purchaseOrder.pending);
  const suppliers = useAppSelector((state) => state.supplier.items);
  const items = useAppSelector((state) => state.inventory.items);

  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<PurchaseOrderDraftLine[]>([emptyLine()]);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    dispatch(getSuppliers(supplierListParams({ limit: 100 })));
    dispatch(getInventoryItems({ includeInactive: true, page: 1, limit: 100 }));
  }, [dispatch]);

  const itemById = useMemo(
    () => new Map(items.map((item) => [item._id, item])),
    [items]
  );
  const total = poDraftTotal(rows);

  const patchRow = (index: number, patch: Partial<PurchaseOrderDraftLine>) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  };

  const changeItem = (index: number, itemId: string) => {
    const item = itemById.get(itemId);
    patchRow(index, {
      itemId,
      unit: item ? naturalUnitForBase(item.baseUnit) : "",
    });
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const built = buildCreatePurchaseOrderBody({
      supplierId,
      notes,
      lines: rows,
    });
    setLineErrors(built.lineErrors);
    setSupplierError(built.supplierError);
    setGeneralError(built.generalError);
    if (!built.body) return;
    try {
      const res = await dispatch(createPurchaseOrder(built.body)).unwrap();
      notifySuccess(res.message, "سفارش خرید ساخته شد");
      onClose();
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <form onSubmit={onSubmit}>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col space-y-1">
            <label htmlFor="po-supplier" className={labelClass}>
              تأمین‌کننده
              <span className="text-red-500" aria-hidden="true">
                {" "}
                *
              </span>
            </label>
            <select
              id="po-supplier"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              aria-invalid={supplierError ? true : undefined}
              aria-required
              className={inputClass}
            >
              <option value="">انتخاب تأمین‌کننده…</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
            {supplierError && <p className={errorClass}>{supplierError}</p>}
          </div>
          <div className="flex flex-col space-y-1">
            <label htmlFor="po-notes" className={labelClass}>
              توضیحات
              <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                {" "}
                (اختیاری)
              </span>
            </label>
            <input
              id="po-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={500}
              placeholder="مثلاً تحویل صبح"
              className={inputClass}
            />
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              ردیف‌های کالا
            </h4>
            <button
              type="button"
              onClick={() => setRows((current) => [...current, emptyLine()])}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
            >
              <Plus size={16} />
              ردیف
            </button>
          </div>

          {rows.map((row, index) => {
            const item = itemById.get(row.itemId);
            const units = item ? unitOptionsForBase(item.baseUnit) : [];
            return (
              <div
                key={index}
                className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex flex-col space-y-1 sm:col-span-2">
                    <label
                      htmlFor={`po-item-${index}`}
                      className={labelClass}
                    >
                      کالا
                    </label>
                    <select
                      id={`po-item-${index}`}
                      value={row.itemId}
                      onChange={(e) => changeItem(index, e.target.value)}
                      className={inputClass}
                    >
                      <option value="">انتخاب کالا…</option>
                      {items.map((option) => (
                        <option key={option._id} value={option._id}>
                          {option.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col space-y-1">
                    <label htmlFor={`po-qty-${index}`} className={labelClass}>
                      مقدار
                    </label>
                    <input
                      id={`po-qty-${index}`}
                      dir="ltr"
                      inputMode="decimal"
                      value={row.qty}
                      onChange={(e) => patchRow(index, { qty: e.target.value })}
                      placeholder="۰"
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-col space-y-1">
                    <label htmlFor={`po-unit-${index}`} className={labelClass}>
                      واحد
                    </label>
                    <select
                      id={`po-unit-${index}`}
                      value={row.unit}
                      onChange={(e) => patchRow(index, { unit: e.target.value })}
                      disabled={!item}
                      className={`${inputClass} disabled:opacity-50 disabled:cursor-not-allowed`}
                    >
                      <option value="">انتخاب واحد…</option>
                      {units.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unit.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col space-y-1 sm:col-span-2">
                    <label
                      htmlFor={`po-price-${index}`}
                      className={labelClass}
                    >
                      قیمت هر واحد (تومان)
                    </label>
                    <input
                      id={`po-price-${index}`}
                      dir="ltr"
                      inputMode="decimal"
                      value={row.unitPrice}
                      onChange={(e) =>
                        patchRow(index, { unitPrice: e.target.value })
                      }
                      placeholder="۰"
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    جمع ردیف: {formatPrice(poDraftLineTotal(row))}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((current) =>
                        current.length === 1
                          ? [emptyLine()]
                          : current.filter((_, i) => i !== index)
                      )
                    }
                    className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                    aria-label={`حذف ردیف ${index + 1}`}
                    title="حذف ردیف"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
                {lineErrors[index] && (
                  <p className={errorClass}>{lineErrors[index]}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ember-50 dark:bg-ember-500/10 px-3 py-2">
          <span className="text-sm text-stone-600 dark:text-stone-300">
            جمع کل سفارش
          </span>
          <span className="text-lg font-bold text-ember-700 dark:text-ember-200">
            {formatPrice(total)}
          </span>
        </div>

        {generalError && <p className="text-red-500 text-sm">{generalError}</p>}
      </div>

      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending ? "لطفا صبر کنید..." : "ثبت سفارش خرید"}
        </button>
      </div>
    </form>
  );
}
