"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, ChefHat, Pencil, Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { classifyLoad, loadErrorMessage } from "@/features/dashboard/load-state";
import { sortStations } from "@/features/kitchen/board";
import {
  stationSchema,
  type StationInput,
  type StationValues,
} from "@/features/kitchen/schemas";
import { paginate } from "@/features/order/board";
import {
  createStation,
  deleteStation,
  getStations,
  updateStation,
} from "@/store/station/action";
import type { StationType } from "@/store/station/stationSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";

const PAGE_SIZE = 100;

/**
 * Kitchen station management (#203): the prep areas a menu item is routed to.
 * Reads are `kitchen:read`; create/edit/delete are owner/admin configuration,
 * so an employee session sees the list but no write controls.
 */
export default function StationsPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error } = useAppSelector((s) => s.station);
  const role = useAppSelector((s) => s.user.user?.role);
  const canManage = role === "user" || role === "admin";

  const [page, setPage] = useState(1);
  const [loadError, setLoadError] = useState<unknown>(undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StationType | null>(null);
  const [deleting, setDeleting] = useState<StationType | null>(null);

  const load = useCallback(() => {
    return dispatch(getStations({ page, limit: PAGE_SIZE }))
      .unwrap()
      .then((res) => {
        setLoadError(undefined);
        return res;
      })
      .catch((err) => {
        setLoadError(err);
        throw err;
      });
  }, [dispatch, page]);

  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  const sorted = useMemo(() => sortStations(items), [items]);
  const { totalPages, safePage } = paginate(total, page, PAGE_SIZE);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const loadState = classifyLoad({
    pending,
    error: loadError ?? error,
    count: items.length,
  });

  const retry = () => void load().catch(() => {});

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (station: StationType) => {
    setEditing(station);
    setModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const res = await dispatch(deleteStation(deleting.id)).unwrap();
      notifySuccess(res.message, "ایستگاه حذف شد");
      setDeleting(null);
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Link
              href="/dashboard/kitchen"
              className="mb-2 inline-flex min-h-11 items-center gap-1 text-xs text-ember-700 transition-colors hover:underline motion-reduce:transition-none dark:text-ember-200"
            >
              <ArrowRight size={14} aria-hidden="true" />
              بازگشت به نمایش آشپزخانه
            </Link>
            <h1 className="flex items-center gap-2 text-lg font-bold text-stone-900 dark:text-stone-100">
              <ChefHat size={20} aria-hidden="true" />
              ایستگاه‌های آشپزخانه
            </h1>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
              هر آیتم منو را به یک ایستگاه آماده‌سازی وصل کنید تا فقط خطوط همان
              ایستگاه روی صفحه آشپزخانه دیده شود.
            </p>
          </div>
          {canManage && (
            <Button type="button" onClick={openCreate} className="min-h-11">
              <Plus size={16} aria-hidden="true" className="me-1.5" />
              ایستگاه جدید
            </Button>
          )}
        </div>

        {loadState === "error" ? (
          <ErrorState
            error={loadError ?? error}
            message={loadErrorMessage(
              loadError ?? error,
              "دریافت ایستگاه‌ها انجام نشد"
            )}
            onRetry={retry}
          />
        ) : (
          <>
            {loadState === "stale" && <StaleNotice onRetry={retry} />}
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-white/10 dark:text-stone-400">
                  <tr>
                    <th className="px-4 py-3">نام</th>
                    <th className="px-4 py-3 text-center">وضعیت</th>
                    <th className="px-4 py-3 text-center">ترتیب</th>
                    <th className="px-4 py-3 text-center">آیتم‌ها</th>
                    {canManage && (
                      <th className="px-4 py-3 text-center">اکشن</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((station) => (
                    <tr
                      key={station.id}
                      className="border-b border-stone-100 transition-colors hover:bg-stone-50 motion-reduce:transition-none dark:border-white/5 dark:hover:bg-white/5"
                    >
                      <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                        {station.name}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge tone={station.isActive ? "success" : "neutral"}>
                          {station.isActive ? "فعال" : "غیرفعال"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                        {formatNumber(station.sortOrder)}
                      </td>
                      <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                        {formatNumber(station.itemCount)}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3">
                          <div className="flex justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(station)}
                              aria-label={`ویرایش ${station.name}`}
                              title="ویرایش"
                              className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ember-600 transition-colors hover:bg-ember-500/10 motion-reduce:transition-none dark:text-ember-200"
                            >
                              <Pencil size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleting(station)}
                              aria-label={`حذف ${station.name}`}
                              title="حذف"
                              className="grid min-h-11 min-w-11 place-items-center rounded-lg text-red-600 transition-colors hover:bg-red-500/10 motion-reduce:transition-none dark:text-red-400"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}

                  {sorted.length === 0 && (
                    <tr>
                      <td
                        colSpan={canManage ? 5 : 4}
                        className="py-6 text-center text-stone-500 dark:text-stone-400"
                      >
                        {loadState === "loading"
                          ? "در حال دریافت..."
                          : "ایستگاهی ثبت نشده است"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "ویرایش ایستگاه" : "ایستگاه جدید"}
        maxWidth="max-w-md"
        mobileSheet
      >
        <StationForm
          station={editing}
          onClose={() => {
            setModalOpen(false);
            void load().catch(() => {});
          }}
        />
      </Modal>

      <ConfirmDialog
        isOpen={deleting !== null}
        title="حذف ایستگاه"
        description={
          deleting
            ? `آیا «${deleting.name}» حذف شود؟ آیتم‌های وصل‌شده بدون ایستگاه می‌شوند و حذف نمی‌شوند.`
            : ""
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

/**
 * One station editor. The create and edit forms share it; an edit prefills
 * from the row and always sends the three editable fields, so a cleared
 * checkbox reaches the server as `false` rather than as an omitted key.
 */
function StationForm({
  station,
  onClose,
}: {
  station: StationType | null;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((s) => s.station.pending);

  const form = useForm<StationInput, unknown, StationValues>({
    resolver: zodResolver(stationSchema),
    defaultValues: {
      name: station?.name ?? "",
      isActive: station?.isActive ?? true,
      sortOrder: station?.sortOrder ?? 0,
    },
    mode: "onChange",
  });

  const submit = async (values: StationValues) => {
    try {
      const res = station
        ? await dispatch(updateStation({ id: station.id, ...values })).unwrap()
        : await dispatch(createStation(values)).unwrap();
      notifySuccess(
        res.message,
        station ? "ایستگاه به‌روزرسانی شد" : "ایستگاه ساخته شد"
      );
      onClose();
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
      <InputField
        control={form.control}
        name="name"
        label="نام ایستگاه"
        placeholder="مثلاً گریل، بار، دسر"
        requirement="required"
      />
      <NumericField
        control={form.control}
        name="sortOrder"
        label="ترتیب نمایش"
        requirement="optional"
        placeholder="۰"
      />
      <CheckBoxField control={form.control} name="isActive" label="فعال" />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} className="min-h-11">
          لغو
        </Button>
        <Button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="min-h-11"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره"}
        </Button>
      </div>
    </form>
  );
}
