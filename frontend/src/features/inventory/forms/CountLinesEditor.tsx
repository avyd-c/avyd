"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateInventoryCount } from "@/store/inventoryCount/action";
import {
  buildUpdateInventoryCountBody,
  countCanEdit,
  countedLineCount,
  countLineInputValue,
  formatVarianceInUnit,
  previewVariance,
  varianceTone,
  type InventoryCountType,
} from "../counts";
import {
  formatBaseQuantity,
  naturalUnitForBase,
  parseQtyInput,
  roundQty,
  toBaseQuantity,
} from "../stock";
import { unitShortLabel } from "../schemas";
import { Badge } from "@/components/Badge";
import { canUseCapability } from "@/features/employee/capabilities";
import { notifyError, notifySuccess } from "@/libs/toast";
import { formatNumber } from "@/libs/price";

const inputClass =
  "w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";

/**
 * The counted quantities of one stock count (#204). Editable only while the
 * count is a draft; a counted/approved snapshot renders read-only. Saving
 * sends the exact `POST /inventory-count/update` body from the pure helper.
 *
 * Deliberate deviation from the RHF+zod convention (frontend/AGENTS.md §4):
 * the inputs mirror the count's lines and the validation/body construction is
 * the pure, vitest-covered `buildUpdateInventoryCountBody`; a parallel zod
 * schema would duplicate those rules with no DOM test to prove the wiring.
 */
export function CountLinesEditor({ count }: { count: InventoryCountType }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventoryCount.pending);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const editable = canWrite && countCanEdit(count.status);

  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      count.lines.map((line) => [line.id, countLineInputValue(line)])
    )
  );
  const [notes, setNotes] = useState(count.notes);
  const [initialNotes, setInitialNotes] = useState(count.notes);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  // Re-seed when the server snapshot changes (mount, save, submit, approve).
  // Typing does not touch `count`, so an in-flight edit is never clobbered.
  useEffect(() => {
    setValues(
      Object.fromEntries(count.lines.map((line) => [line.id, countLineInputValue(line)]))
    );
    setNotes(count.notes);
    setInitialNotes(count.notes);
    setLineErrors({});
    setGeneralError(null);
  }, [count]);

  // A blank box never un-counts a saved line (POST /inventory-count/update
  // has no un-count operation and the pure builder skips blanks), so clearing
  // a counted line is not a change; only an entered, different value is.
  const dirty =
    notes !== initialNotes ||
    count.lines.some((line) => {
      const raw = (values[line.id] ?? "").trim();
      if (raw === "") return false;
      const qty = parseQtyInput(raw);
      if (qty === null) return true;
      return (
        roundQty(toBaseQuantity(qty, naturalUnitForBase(line.baseUnit))) !==
        (line.countedQty ?? -1)
      );
    });

  const onValueChange = (lineId: string, value: string) => {
    setJustSaved(false);
    setValues((current) => ({ ...current, [lineId]: value }));
  };

  const onNotesChange = (value: string) => {
    setJustSaved(false);
    setNotes(value);
  };

  const onSave = async () => {
    const built = buildUpdateInventoryCountBody({
      count,
      values,
      notes: notes !== initialNotes ? notes : undefined,
    });
    setLineErrors(built.lineErrors);
    setGeneralError(built.generalError);
    if (!built.body) return;
    try {
      const res = await dispatch(updateInventoryCount(built.body)).unwrap();
      notifySuccess(res.message, "شمارش ذخیره شد");
      setJustSaved(true);
    } catch (err) {
      setJustSaved(false);
      notifyError(err);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500 dark:text-stone-400">
        {formatNumber(countedLineCount(count.lines))} از{" "}
        {formatNumber(count.lines.length)} ردیف شمارش شده است
      </p>
      {editable && (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          خالی یعنی شمارش نشده؛ ۰ یعنی موجود نیست. پاک‌کردن مقدار ذخیره‌شده آن را حذف نمی‌کند.
        </p>
      )}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm text-right">
          <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
            <tr>
              <th className="px-4 py-3">کالا</th>
              <th className="px-4 py-3 text-center">موجودی سیستم</th>
              <th className="px-4 py-3 text-center">مقدار شمارش</th>
              <th className="px-4 py-3 text-center">اختلاف</th>
            </tr>
          </thead>
          <tbody>
            {count.lines.map((line) => {
              const naturalUnit = unitShortLabel(
                naturalUnitForBase(line.baseUnit)
              );
              const raw = values[line.id] ?? "";
              const liveVariance = editable
                ? previewVariance(line, raw)
                : line.variance;
              return (
                <tr
                  key={line.id}
                  data-count-line={line.id}
                  tabIndex={-1}
                  className="scroll-mt-24 border-b border-stone-100 dark:border-white/5"
                >
                  <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                    {line.itemName}
                  </td>
                  <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                    {formatBaseQuantity(line.systemQty, line.baseUnit)}
                  </td>
                  <td className="px-4 py-3">
                    {editable ? (
                      <div className="mx-auto max-w-44">
                        <div className="flex items-center gap-2">
                          <input
                            dir="ltr"
                            inputMode="decimal"
                            value={raw}
                            onChange={(e) =>
                              onValueChange(line.id, e.target.value)
                            }
                            aria-label={`مقدار شمارش ${line.itemName}`}
                            className={inputClass}
                          />
                          <span className="shrink-0 text-xs text-stone-500 dark:text-stone-400">
                            {naturalUnit}
                          </span>
                        </div>
                        {raw.trim() === "" && line.countedQty === null && (
                          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                            شمارش نشده
                          </p>
                        )}
                        {lineErrors[line.id] && (
                          <p className="text-red-500 text-xs mt-1">
                            {lineErrors[line.id]}
                          </p>
                        )}
                      </div>
                    ) : line.countedQty === null ? (
                      <div className="text-center">
                        <Badge tone="neutral">شمارش نشده</Badge>
                      </div>
                    ) : (
                      <div className="text-center text-stone-900 dark:text-stone-100">
                        {formatBaseQuantity(line.countedQty, line.baseUnit)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge tone={varianceTone(liveVariance)}>
                      {formatVarianceInUnit(liveVariance, line.baseUnit)}
                    </Badge>
                  </td>
                </tr>
              );
            })}
            {count.lines.length === 0 && (
              <tr>
                <td
                  colSpan={4}
                  className="text-center py-6 text-stone-500 dark:text-stone-400"
                >
                  ردیفی ثبت نشده است
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Phone cards */}
      <div className="md:hidden space-y-2">
        {count.lines.map((line) => {
          const naturalUnit = unitShortLabel(naturalUnitForBase(line.baseUnit));
          const raw = values[line.id] ?? "";
          const liveVariance = editable
            ? previewVariance(line, raw)
            : line.variance;
          return (
            <div
              key={line.id}
              data-count-line={line.id}
              tabIndex={-1}
              className="scroll-mt-24 rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-stone-900 dark:text-stone-100">
                  {line.itemName}
                </span>
                <Badge tone={varianceTone(liveVariance)}>
                  {formatVarianceInUnit(liveVariance, line.baseUnit)}
                </Badge>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                موجودی سیستم:{" "}
                {formatBaseQuantity(line.systemQty, line.baseUnit)}
              </p>
              {editable ? (
                <>
                  <div className="flex items-center gap-2">
                    <input
                      dir="ltr"
                      inputMode="decimal"
                      value={raw}
                      onChange={(e) =>
                        onValueChange(line.id, e.target.value)
                      }
                      aria-label={`مقدار شمارش ${line.itemName}`}
                      className={inputClass}
                    />
                    <span className="shrink-0 text-xs text-stone-500 dark:text-stone-400">
                      {naturalUnit}
                    </span>
                  </div>
                  {raw.trim() === "" && line.countedQty === null && (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      شمارش نشده
                    </p>
                  )}
                  {lineErrors[line.id] && (
                    <p className="text-red-500 text-xs">{lineErrors[line.id]}</p>
                  )}
                </>
              ) : line.countedQty === null ? (
                <Badge tone="neutral">شمارش نشده</Badge>
              ) : (
                <p className="text-sm text-stone-900 dark:text-stone-100">
                  شمارش‌شده: {formatBaseQuantity(line.countedQty, line.baseUnit)}
                </p>
              )}
            </div>
          );
        })}
        {count.lines.length === 0 && (
          <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
            ردیفی ثبت نشده است
          </p>
        )}
      </div>

      {editable && (
        <div className="space-y-3">
          <div className="flex flex-col space-y-1">
            <label
              htmlFor="count-edit-notes"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              توضیحات
            </label>
            <input
              id="count-edit-notes"
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              maxLength={500}
              className={inputClass}
            />
          </div>
          {generalError && (
            <p className="text-red-500 text-sm">{generalError}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              {dirty ? (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  تغییرات ذخیره نشده
                </p>
              ) : justSaved ? (
                <p className="text-sm text-green-700 dark:text-green-400">
                  ذخیره شد
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onSave}
              disabled={pending}
              className="inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save size={16} />
              {pending ? "لطفا صبر کنید..." : "ذخیره شمارش"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
