"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useDispatch, useSelector } from "react-redux";
import { Pencil, Plus, Search, Trash2, Wallet } from "lucide-react";
import { AppDispatch, RootState } from "@/store";
import { getEmployees, deleteEmployee } from "@/store/employee/action";
import { getCashRegisters } from "@/store/cashRegister/action";
import { getCurrentPlan } from "@/store/subscription/action";
import { isCounterAllowed, canCreateCounter, upgradeTargetForCounter } from "@/store/subscription/format";
import { formatNumber } from "@/libs/price";
import { notifySuccess, notifyError } from "@/libs/toast";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { PermissionDeniedState } from "@/components/ErrorState";
import { isPermissionDenied, permissionDeniedMessage } from "@/features/dashboard/load-state";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { EmployeeForm } from "@/features/employee/forms/EmployeeForm";
import {
  EmployeeEditForm,
  type EditableEmployee,
} from "@/features/employee/forms/EmployeeEditForm";

const INPUT_CLASS =
  "w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100";

const statusLabel = (active: boolean) => (active ? "فعال" : "غیرفعال");

export default function EmployeesPage() {
  const dispatch = useDispatch<AppDispatch>();
  const employees = useSelector(
    (s: RootState) => s.employee.items,
  ) as unknown as EditableEmployee[];
  const employeeError = useSelector((s: RootState) => s.employee.lastError);
  const registers = useSelector((s: RootState) => s.cashRegister.items) as {
    _id: string;
    name?: string;
  }[];
  const current = useSelector((s: RootState) => s.subscription.current);
  const plans = useSelector((s: RootState) => s.subscription.plans);

  const [showCreate, setShowCreate] = useState(false);
  const [editTarget, setEditTarget] = useState<EditableEmployee | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [query, setQuery] = useState("");

  const reload = () => {
    dispatch(getEmployees());
    dispatch(getCurrentPlan());
  };

  useEffect(() => {
    dispatch(getEmployees());
    dispatch(getCurrentPlan());
    dispatch(getCashRegisters());
  }, [dispatch]);

  const limits = current?.plan?.limits;
  const usage = current?.usage;
  const allowed = isCounterAllowed(limits, "employees");
  const registersAllowed = isCounterAllowed(limits, "cashRegisters");
  const canCreate =
    allowed && canCreateCounter(limits, "employees", usage?.employees ?? 0);

  const registerName = (id: string) => {
    const found = registers.find((register) => register._id === id);
    return found?.name ?? "صندوق حذف‌شده";
  };

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return employees;
    return employees.filter((employee) =>
      [employee.name, employee.username, employee.position]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [employees, query]);

  const confirmDelete = () => {
    if (!deleteId || deleting) return;
    setDeleting(true);
    dispatch(deleteEmployee(deleteId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "کارمند حذف شد");
        reload();
      })
      .catch((err) => notifyError(err))
      .finally(() => {
        setDeleting(false);
        setDeleteId(null);
      });
  };

  // The plan gate and the ready view are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
      کارمندان
    </h1>
  );

  // A 403 from the staff list is not retryable: an employee session without
  // the capability (or a non-owner) is refused by the guard, so show the
  // shared permission-denied state with a way out instead of an empty table.
  if (isPermissionDenied(employeeError)) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <Card>
          <PermissionDeniedState
            message={permissionDeniedMessage(employeeError)}
          />
        </Card>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="کارمندان در پلن فعلی شما فعال نیست"
          description="برای افزودن و مدیریت کارمندان، پلن اشتراک خود را ارتقا دهید."
          requiredPlan={upgradeTargetForCounter(plans, "employees")}
        />
      </div>
    );
  }

  return (
    <>
      <ConfirmDialog
        isOpen={!!deleteId}
        title="حذف کامل کارمند"
        description="نام این کارمند از سابقهٔ شیفت‌ها و سفارش‌ها جدا می‌شود. برای پایان همکاری بهتر است او را ویرایش و غیرفعال کنید. ادامه می‌دهید؟"
        confirmText="بله، حذف کن"
        cancelText="انصراف"
        pending={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />

      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title="افزودن کارمند"
        maxWidth="max-w-lg"
        mobileSheet
      >
        <EmployeeForm
          registers={registers}
          onClose={() => {
            setShowCreate(false);
            reload();
          }}
        />
      </Modal>

      <Modal
        isOpen={!!editTarget}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `ویرایش ${editTarget.name ?? "کارمند"}` : "ویرایش کارمند"}
        maxWidth="max-w-lg"
        mobileSheet
      >
        {editTarget && (
          <EmployeeEditForm
            employee={editTarget}
            registers={registers}
            onClose={() => {
              setEditTarget(null);
              reload();
            }}
          />
        )}
      </Modal>

      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            {pageTitle}
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              {formatNumber(usage?.employees ?? 0)} کارمند فعال از{" "}
              {formatNumber(limits?.employees ?? "∞")}
            </p>
          </div>
          <Button
            type="button"
            className="gap-2"
            disabled={!canCreate}
            onClick={() => setShowCreate(true)}
          >
            <Plus size={18} />
            افزودن کارمند
          </Button>
        </div>

        {!canCreate && (
          <p className="text-sm text-stone-500 dark:text-stone-400">
            سقف کارمندان پلن فعلی پر شده است. برای افزودن کارمند بیشتر، پلن را
            ارتقا دهید.
          </p>
        )}

        {registers.length === 0 && (
          <p className="rounded-xl border border-dashed border-ember-500/40 dark:border-ember-500/30 bg-ember-50/60 dark:bg-ember-500/5 px-4 py-3 text-sm text-stone-600 dark:text-stone-300">
            {registersAllowed ? (
              <>
                هنوز صندوقی نساخته‌اید. برای اینکه کارمند بتواند شیفت باز کند،
                ابتدا از{" "}
                <Link
                  href="/dashboard/cash-registers"
                  className="text-ember-600 dark:text-ember-200 underline underline-offset-4 transition-colors motion-reduce:transition-none"
                >
                  صفحهٔ صندوق‌ها
                </Link>{" "}
                یک صندوق بسازید.
              </>
            ) : (
              <>
                هنوز صندوقی نساخته‌اید و قابلیت صندوق در پلن فعلی شما فعال نیست.
                برای باز کردن شیفت کارمندان،{" "}
                <Link
                  href="/dashboard/settings/billing"
                  className="text-ember-600 dark:text-ember-200 underline underline-offset-4 transition-colors motion-reduce:transition-none"
                >
                  پلن اشتراک
                </Link>{" "}
                را ارتقا دهید.
              </>
            )}
          </p>
        )}

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              فهرست کارمندان
            </h2>
            <div className="relative w-full sm:w-64">
              <Search
                size={18}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="جستجوی نام، نام کاربری یا سمت..."
                aria-label="جستجوی کارمندان"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="text-stone-500 dark:text-stone-400 text-center py-6 text-sm">
              {employees.length === 0
                ? "کارمندی ثبت نشده است."
                : "کارمندی با این عبارت پیدا نشد."}
            </p>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                    <tr>
                      <th className="px-4 py-3">نام</th>
                      <th className="px-4 py-3">نام کاربری</th>
                      <th className="px-4 py-3">سمت</th>
                      <th className="px-4 py-3">صندوق‌ها</th>
                      <th className="px-4 py-3 text-center">وضعیت</th>
                      <th className="px-4 py-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((employee) => {
                      const active = employee.isActive !== false;
                      return (
                        <tr
                          key={employee._id}
                          className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                        >
                          <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                            {employee.name}
                          </td>
                          <td className="px-4 py-3 text-stone-600 dark:text-stone-300" dir="ltr">
                            {employee.username}
                          </td>
                          <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                            {employee.position || "—"}
                          </td>
                          <td className="px-4 py-3">
                            <RegisterNames
                              ids={employee.cashRegisters ?? []}
                              nameOf={registerName}
                            />
                          </td>
                          <td className="px-4 py-3 text-center">
                            <Badge tone={active ? "success" : "neutral"}>
                              {statusLabel(active)}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setEditTarget(employee)}
                                className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                                aria-label={`ویرایش ${employee.name ?? "کارمند"}`}
                                title="ویرایش"
                              >
                                <Pencil size={18} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteId(employee._id)}
                                className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                                aria-label={`حذف ${employee.name ?? "کارمند"}`}
                                title="حذف"
                              >
                                <Trash2 size={18} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Phone cards */}
              <div className="md:hidden space-y-2">
                {filtered.map((employee) => {
                  const active = employee.isActive !== false;
                  return (
                    <div
                      key={employee._id}
                      className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                            {employee.name}
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400">
                            <span dir="ltr">{employee.username}</span>
                            {employee.position ? ` • ${employee.position}` : ""}
                          </p>
                        </div>
                        <Badge tone={active ? "success" : "neutral"}>
                          {statusLabel(active)}
                        </Badge>
                      </div>
                      <div className="flex items-start gap-1 text-xs text-stone-500 dark:text-stone-400">
                        <Wallet size={14} className="mt-0.5 shrink-0" />
                        <RegisterNames
                          ids={employee.cashRegisters ?? []}
                          nameOf={registerName}
                        />
                      </div>
                      <div className="flex justify-end gap-1 border-t border-stone-100 dark:border-white/5 pt-2">
                        <button
                          type="button"
                          onClick={() => setEditTarget(employee)}
                          className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                          aria-label={`ویرایش ${employee.name ?? "کارمند"}`}
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteId(employee._id)}
                          className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                          aria-label={`حذف ${employee.name ?? "کارمند"}`}
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

/** Comma-separated register names, or a muted «بدون صندوق». */
function RegisterNames({
  ids,
  nameOf,
}: {
  ids: string[];
  nameOf: (id: string) => string;
}) {
  if (ids.length === 0) {
    return <span className="text-xs text-stone-500 dark:text-stone-400">بدون صندوق</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <span
          key={id}
          className="inline-flex rounded-full bg-stone-100 dark:bg-white/5 px-2 py-0.5 text-xs text-stone-600 dark:text-stone-300"
        >
          {nameOf(id)}
        </span>
      ))}
    </div>
  );
}
