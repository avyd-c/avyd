"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Banknote,
  Edit,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteExpense, getExpenses } from "@/store/expense/action";
import { formatNumber } from "@/libs/price";
import { formatFaDateTime } from "@/features/order/constants";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import { JalaliDateInput } from "@/components/forms/fields/JalaliDateInput";
import { ExpenseForm } from "@/features/expense/forms/ExpenseForm";
import {
  EXPENSE_FILTER_OPTIONS,
  formatExpenseAmount,
  isValidExpenseRange,
  sumExpenseAmounts,
  type ExpenseType,
} from "@/features/expense/expense";
import { expenseCategoryLabel } from "@/features/expense/schemas";
import { canUseCapability } from "@/features/employee/capabilities";

const PAGE_SIZE = 10;

const controlBase =
  "w-full py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100";
const controlClass = `${controlBase} px-3`;
/** Search keeps its icon on the right, so the padding is asymmetric. */
const searchControlClass = `${controlBase} pl-4 pr-10`;
const labelClass =
  "text-sm font-medium text-stone-700 dark:text-stone-300";

/**
 * The expense ledger (#273): filters + server pagination, a create/edit modal
 * and a confirmed delete, with loading / empty / error / stale kept apart by
 * `classifyLoad` so a failed fetch never renders as «هزینهای پیدا نشد».
 */
export default function ExpensesPage() {
  const dispatch = useAppDispatch();
  const { expenses, total, pending, error, lastError } = useAppSelector(
    (state) => state.expense
  );
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "expenses:write");

  const [page, setPage] = useState(1);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseType | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const rangeValid = isValidExpenseRange(from, to);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [from, to, category, debounced]);

  const load = useCallback(() => {
    if (!rangeValid) return;
    dispatch(
      getExpenses({
        page,
        limit: PAGE_SIZE,
        from: from || undefined,
        to: to || undefined,
        category: category || undefined,
        search: debounced || undefined,
      })
    );
  }, [dispatch, page, from, to, category, debounced, rangeValid]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageTotal = sumExpenseAmounts(expenses);
  const listState = classifyLoad({
    pending,
    error,
    count: expenses.length,
  });

  const clearFilters = () => {
    setFrom("");
    setTo("");
    setCategory("");
    setSearch("");
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (expense: ExpenseType) => {
    setEditing(expense);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
    load();
  };

  const confirmDelete = () => {
    if (!deleteId) return;
    dispatch(deleteExpense(deleteId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "هزینه حذف شد");
        load();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteId(null));
  };

  return (
    <>
      <ConfirmDialog
        isOpen={canWrite && !!deleteId}
        title="حذف هزینه"
        description="این هزینه برای همیشه حذف می‌شود. ادامه می‌دهید؟"
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />

      <Modal
        isOpen={canWrite && formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "ویرایش هزینه" : "هزینه جدید"}
        maxWidth="max-w-lg"
        mobileSheet
      >
        <ExpenseForm expense={editing} onClose={closeForm} />
      </Modal>

      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Card>
            <div className="flex items-center gap-3 mb-2">
              <span className="w-10 h-10 rounded-xl bg-ember-500/10 dark:bg-ember-500/20 text-ember-600 dark:text-ember-200 grid place-items-center shrink-0">
                <Wallet size={20} />
              </span>
              <span className="text-sm text-stone-500 dark:text-stone-400">
                هزینه‌های ثبت‌شده
              </span>
            </div>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {formatNumber(total)}
              <span className="text-sm font-normal text-stone-500 dark:text-stone-400 ms-1">
                مورد
              </span>
            </p>
          </Card>

          <Card>
            <div className="flex items-center gap-3 mb-2">
              <span className="w-10 h-10 rounded-xl bg-caramel-500/10 dark:bg-caramel-500/20 text-caramel-600 dark:text-caramel-300 grid place-items-center shrink-0">
                <Banknote size={20} />
              </span>
              <span className="text-sm text-stone-500 dark:text-stone-400">
                جمع این صفحه
              </span>
            </div>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {formatExpenseAmount(pageTotal)}
            </p>
          </Card>
        </div>

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <Wallet size={20} className="text-ember-600 dark:text-ember-200" />
              هزینه‌ها
            </h1>
            {canWrite && (
              <Button
                type="button"
                size="sm"
                className="gap-2"
                onClick={openCreate}
              >
                <Plus size={18} />
                هزینه جدید
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <JalaliDateInput label="از تاریخ" value={from} onChange={setFrom} />
            <JalaliDateInput label="تا تاریخ" value={to} onChange={setTo} />

            <div className="flex flex-col gap-1">
              <label htmlFor="expense-category" className={labelClass}>
                دسته‌بندی
              </label>
              <select
                id="expense-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className={controlClass}
              >
                {EXPENSE_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="expense-search" className={labelClass}>
                جست‌وجو
              </label>
              <div className="relative">
                <input
                  id="expense-search"
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="جست‌وجو در توضیحات..."
                  className={searchControlClass}
                />
                <Search
                  size={18}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                />
              </div>
            </div>
          </div>

          {(from || to || category || search) && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={clearFilters}
              >
                <X size={16} />
                پاک کردن فیلترها
              </Button>
            </div>
          )}

          {!rangeValid && (
            <p className="mb-4 text-sm text-red-600 dark:text-red-400">
              تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد.
            </p>
          )}

          {listState === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">تاریخ</th>
                  <th className="px-4 py-3">دسته‌بندی</th>
                  <th className="px-4 py-3">مبلغ</th>
                  <th className="px-4 py-3">توضیحات</th>
                  <th className="px-4 py-3 text-center">رسید</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((expense) => (
                  <tr
                    key={expense._id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-stone-600 dark:text-stone-300">
                      {formatFaDateTime(expense.date)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge>{expenseCategoryLabel(expense.category)}</Badge>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold text-stone-900 dark:text-stone-100">
                      {formatExpenseAmount(expense.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className="block max-w-[18rem] truncate text-stone-600 dark:text-stone-300"
                        title={expense.note || undefined}
                      >
                        {expense.note || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {expense.receiptMediaId ? (
                        <span className="inline-flex items-center gap-1 text-xs text-ember-700 dark:text-ember-100">
                          <Paperclip size={14} aria-hidden="true" />
                          پیوست
                        </span>
                      ) : (
                        <span className="text-stone-400 dark:text-stone-500">
                          —
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canWrite ? (
                        <div className="flex justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(expense)}
                            className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                            aria-label={`ویرایش هزینه ${formatFaDateTime(expense.date)}`}
                            title="ویرایش"
                          >
                            <Edit size={18} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(expense._id)}
                            className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                            aria-label={`حذف هزینه ${formatFaDateTime(expense.date)}`}
                            title="حذف"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      ) : (
                        <span className="block text-center text-stone-400 dark:text-stone-500">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                ))}

                {expenses.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      {listState === "loading" ? (
                        "در حال دریافت..."
                      ) : listState === "error" ? (
                        <ErrorState
                          compact
                          error={lastError}
                          message={loadErrorMessage(
                            error,
                            "دریافت هزینه‌ها انجام نشد"
                          )}
                          onRetry={load}
                        />
                      ) : (
                        "هزینه‌ای پیدا نشد"
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Phone cards */}
          <div className="md:hidden space-y-2">
            {expenses.map((expense) => (
              <div
                key={expense._id}
                className="rounded-xl border border-stone-200 dark:border-white/10 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-stone-500 dark:text-stone-400">
                      {formatFaDateTime(expense.date)}
                    </p>
                    <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100">
                      {formatExpenseAmount(expense.amount)}
                    </p>
                  </div>
                  <Badge>{expenseCategoryLabel(expense.category)}</Badge>
                </div>
                {expense.note && (
                  <p className="mt-2 truncate text-sm text-stone-600 dark:text-stone-300">
                    {expense.note}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    {expense.receiptMediaId ? (
                      <span className="inline-flex items-center gap-1">
                        <Paperclip size={14} aria-hidden="true" />
                        رسید پیوست شده
                      </span>
                    ) : (
                      "بدون رسید"
                    )}
                  </span>
                  {canWrite && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(expense)}
                        className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                        aria-label={`ویرایش هزینه ${formatFaDateTime(expense.date)}`}
                        title="ویرایش"
                      >
                        <Edit size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteId(expense._id)}
                        className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                        aria-label={`حذف هزینه ${formatFaDateTime(expense.date)}`}
                        title="حذف"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {expenses.length === 0 &&
              (listState === "error" ? (
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <ErrorState
                    compact
                    error={lastError}
                    message={loadErrorMessage(
                      error,
                      "دریافت هزینه‌ها انجام نشد"
                    )}
                    onRetry={load}
                  />
                </div>
              ) : (
                <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                  {listState === "loading"
                    ? "در حال دریافت..."
                    : "هزینه‌ای پیدا نشد"}
                </p>
              ))}
          </div>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </Card>
      </div>
    </>
  );
}
