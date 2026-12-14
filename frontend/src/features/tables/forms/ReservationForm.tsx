"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  reservationFormSchema,
  type ReservationFormInput,
  type ReservationFormValues,
} from "../schemas";
import {
  hasReservationChanges,
  reservationCreatePayload,
  reservationToFormValues,
  reservationUpdatePayload,
} from "../payloads";
import { combineDateTime } from "../datetime";
import {
  isValidWindow,
  nextReservationStatuses,
  overlappingReservations,
  reservationStatusLabel,
} from "../reservation";
import type { ReservationType, TableType } from "../types";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { JalaliDateField } from "@/components/forms/fields/JalaliDateField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createReservation, updateReservation } from "@/store/tables/action";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess, notifyWarning } from "@/libs/toast";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";

interface ReservationFormProps {
  /** Existing reservation for edit; null/absent for create. */
  reservation?: ReservationType | null;
  tables: TableType[];
  /** The loaded page, used only for the overlap preview. */
  reservations: ReservationType[];
  onClose: () => void;
}

/** Local noon of today, the picker's own shape. */
function todayNoon(): string {
  const now = new Date();
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    12
  ).toISOString();
}

/**
 * Create/edit modal body for one reservation.
 *
 * `startsAt`/`endsAt` are two controls each (Jalali day + `HH:mm`) and are
 * combined only in `payloads.ts`. The overlap and capacity hints are previews
 * of the server's own checks; the authoritative 409/400 message is rendered at
 * the bottom of the form when the request fails.
 */
export function ReservationForm({
  reservation,
  tables,
  reservations,
  onClose,
}: ReservationFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.tables.pending);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<ReservationFormInput, unknown, ReservationFormValues>({
    resolver: zodResolver(reservationFormSchema),
    defaultValues: reservation
      ? reservationToFormValues(reservation)
      : {
          tableId: "",
          customerName: "",
          customerPhone: "",
          startsAtDate: todayNoon(),
          startsAtTime: "20:00",
          endsAtDate: todayNoon(),
          endsAtTime: "22:00",
          partySize: 2,
          notes: "",
        },
    mode: "onChange",
  });

  const tableId = form.watch("tableId");
  const startsAtDate = form.watch("startsAtDate");
  const startsAtTime = form.watch("startsAtTime");
  const endsAtDate = form.watch("endsAtDate");
  const endsAtTime = form.watch("endsAtTime");
  const partySize = Number(form.watch("partySize") ?? 0);

  const startsAt = combineDateTime(startsAtDate ?? "", startsAtTime ?? "");
  const endsAt = combineDateTime(endsAtDate ?? "", endsAtTime ?? "");
  const selectedTable = tables.find((table) => table._id === tableId) ?? null;
  const overlaps =
    isValidWindow(startsAt, endsAt)
      ? overlappingReservations(
          { tableId, startsAt, endsAt },
          reservations,
          reservation?._id
        )
      : [];
  const capacityExceeded =
    selectedTable !== null && partySize > selectedTable.capacity;

  const onSubmit = async (values: ReservationFormValues) => {
    setServerError(null);
    // The update body is a diff: an unchanged window is never re-sent, so a
    // note-only edit cannot trip the backend's overlap/capacity re-check.
    const updateBody = reservation
      ? reservationUpdatePayload(reservation, values)
      : null;
    if (updateBody && !hasReservationChanges(updateBody)) {
      notifyWarning("تغییری برای ذخیره وجود ندارد.");
      return;
    }
    try {
      const res = updateBody
        ? await dispatch(updateReservation(updateBody)).unwrap()
        : await dispatch(createReservation(reservationCreatePayload(values))).unwrap();
      notifySuccess(res.message, reservation ? "رزرو ویرایش شد" : "رزرو ثبت شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      // Overlap (409) and capacity (400) arrive as an envelope message, not a
      // field error, so they must be shown here or they would only be a toast.
      setServerError(getApiMessage(err, "ثبت رزرو انجام نشد"));
      notifyError(err);
    }
  };

  const tableOptions = tables.map((table) => ({
    value: table._id,
    label: `${table.label} (ظرفیت ${formatNumber(table.capacity)} نفر)`,
  }));

  const statusOptions = reservation
    ? [
        {
          value: reservation.status,
          label: reservationStatusLabel(reservation.status),
        },
        ...nextReservationStatuses(reservation.status).map((status) => ({
          value: status,
          label: reservationStatusLabel(status),
        })),
      ]
    : [];

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="p-4 space-y-4">
        <SelectInput
          control={form.control}
          name="tableId"
          label="میز"
          requirement="required"
          placeholder="انتخاب میز"
          options={tableOptions}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField
            control={form.control}
            name="customerName"
            label="نام مشتری"
            requirement="required"
            placeholder="نام و نام خانوادگی"
          />
          <InputField
            control={form.control}
            name="customerPhone"
            label="شماره تلفن"
            requirement="optional"
            placeholder="۰۹۱۲..."
            dir="ltr"
          />
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-3">
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
            زمان شروع
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <JalaliDateField
              control={form.control}
              name="startsAtDate"
              label="تاریخ شروع"
              placeholder="انتخاب تاریخ"
            />
            <InputField
              control={form.control}
              name="startsAtTime"
              label="ساعت شروع"
              type="time"
              dir="ltr"
            />
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-3">
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
            زمان پایان
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <JalaliDateField
              control={form.control}
              name="endsAtDate"
              label="تاریخ پایان"
              placeholder="انتخاب تاریخ"
            />
            <InputField
              control={form.control}
              name="endsAtTime"
              label="ساعت پایان"
              type="time"
              dir="ltr"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <NumericField
            control={form.control}
            name="partySize"
            label="تعداد مهمانان"
            requirement="required"
            placeholder="مثلاً ۴"
          />
          {reservation && (
            <SelectInput
              control={form.control}
              name="status"
              label="وضعیت"
              options={statusOptions}
            />
          )}
        </div>

        <InputField
          control={form.control}
          name="notes"
          label="یادداشت"
          requirement="optional"
          placeholder="مثلاً کنار پنجره یا جشن تولد"
        />

        {(overlaps.length > 0 || capacityExceeded) && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300 space-y-1">
            {overlaps.length > 0 && (
              <p>
                این بازه با {formatNumber(overlaps.length)} رزرو دیگر روی همین
                میز تداخل دارد:{" "}
                {overlaps.map((row) => formatFaDateTime(row.startsAt)).join("، ")}
              </p>
            )}
            {capacityExceeded && selectedTable && (
              <p>
                تعداد مهمانان از ظرفیت میز (
                {formatNumber(selectedTable.capacity)} نفر) بیشتر است.
              </p>
            )}
          </div>
        )}

        {form.formState.errors.root?.message && (
          <p className="text-red-500 text-sm">
            {form.formState.errors.root.message}
          </p>
        )}
        {serverError && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
          >
            {serverError}
          </p>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition motion-reduce:transition-none"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
