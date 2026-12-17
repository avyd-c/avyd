"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getInventoryItems } from "@/store/inventory/action";
import { createInventoryCount } from "@/store/inventoryCount/action";
import {
  buildCreateInventoryCountBody,
  type CountDraftLine,
  type InventoryCountType,
} from "../counts";
import { naturalUnitForBase } from "../stock";
import { unitShortLabel } from "../schemas";
import { notifyError, notifySuccess } from "@/libs/toast";

const inputClass =
  "w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";
const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";
const errorClass = "text-red-500 text-xs";

const emptyLine = (): CountDraftLine => ({ itemId: "", countedQty: "" });

/**
 * Opens a stock count (#204): pick items and optionally the counted quantity
 * right away. A count may be opened empty and filled on its detail page, so
 * the counted box is optional here.
 *
 * Deliberate deviation from the RHF+zod convention (frontend/AGENTS.md §4):
 * rows are dynamic and the exact request body/validation is the pure,
 * vitest-covered `buildCreateInventoryCountBody`; a second zod schema would
 * duplicate those rules without a DOM test to prove the wiring.
 */
export function InventoryCountCreateForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated?: (count: InventoryCountType) => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventoryCount.pending);
  const items = useAppSelector((state) => state.inventory.items);

  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<CountDraftLine[]>([emptyLine()]);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    dispatch(getInventoryItems({ includeInactive: true, page: 1, limit: 100 }));
  }, [dispatch]);

  const itemById = useMemo(
    () => new Map(items.map((item) => [item._id, item])),
    [items]
  );

  const patchRow = (index: number, patch: Partial<CountDraftLine>) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const built = buildCreateInventoryCountBody({
      notes,
      lines: rows,
      items: items.map((item) => ({
        _id: item._id,
        name: item.name,
        baseUnit: item.baseUnit,
      })),
    });
    setLineErrors(built.lineErrors);
    setGeneralError(built.generalError);
    if (!built.body) return;
    try {
      const res = await dispatch(createInventoryCount(built.body)).unwrap();
      notifySuccess(res.message, "شمارش انبار ساخته شد");
      const created = res.data as InventoryCountType | null;
      if (created && onCreated) onCreated(created);
      else onClose();
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <form onSubmit={onSubmit}>
      <div className="p-4 space-y-4">
        <p className="text-xs text-stone-500 dark:text-stone-400">
          موجودی سیستم هر ردیف هنگام ساخت شمارش ثبت می‌شود؛ بعد از آن تغییر
          موجودی روی این شمارش اثر ندارد.
        </p>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              ردیف‌های شمارش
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
            return (
              <div
                key={index}
                className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_10rem_auto] gap-2 sm:items-end">
                  <div className="flex flex-col space-y-1">
                    <label
                      htmlFor={`count-item-${index}`}
                      className={labelClass}
                    >
                      کالا
                    </label>
                    <select
                      id={`count-item-${index}`}
                      value={row.itemId}
                      onChange={(e) =>
                        patchRow(index, { itemId: e.target.value })
                      }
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
                    <label
                      htmlFor={`count-qty-${index}`}
                      className={labelClass}
                    >
                      مقدار شمارش‌شده
                      {item && (
                        <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                          {" "}
                          ({unitShortLabel(naturalUnitForBase(item.baseUnit))})
                        </span>
                      )}
                    </label>
                    <input
                      id={`count-qty-${index}`}
                      dir="ltr"
                      inputMode="decimal"
                      value={row.countedQty}
                      onChange={(e) =>
                        patchRow(index, { countedQty: e.target.value })
                      }
                      placeholder="اختیاری"
                      className={inputClass}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((current) =>
                        current.length === 1
                          ? [emptyLine()]
                          : current.filter((_, i) => i !== index)
                      )
                    }
                    className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer justify-self-start"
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

        <div className="flex flex-col space-y-1">
          <label htmlFor="count-notes" className={labelClass}>
            توضیحات
            <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
              {" "}
              (اختیاری)
            </span>
          </label>
          <input
            id="count-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="مثلاً شمارش پایان ماه"
            className={inputClass}
          />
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
          {pending ? "لطفا صبر کنید..." : "ساخت شمارش"}
        </button>
      </div>
    </form>
  );
}
