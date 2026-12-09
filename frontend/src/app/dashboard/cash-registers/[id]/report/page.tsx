"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ClipboardList, RefreshCw, Scale, Wallet } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getRegisterReport } from "@/store/cashRegister/action";
import { clearRegisterReport } from "@/store/cashRegister/cashRegisterSlice";
import { getApiMessage } from "@/libs/api-errors";
import { formatNumber, formatPrice } from "@/libs/price";
import { cashDifference } from "@/features/shift/summary";
import { toDateInput } from "@/features/cash-register/report-date";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import StatCard from "@/components/dashboard/StatCard";

type PageState = "loading" | "ready" | "not-found" | "error";

const toIsoStart = (date: string): string =>
  // Full datetimes on purpose: the backend compares `new Date(from/to)`
  // against UTC `createdAt`/`clockInAt` instants, so calendar days must be
  // expanded to day bounds (not sent verbatim like /reports/overview dates).
  new Date(`${date}T00:00:00`).toISOString();

const toIsoEnd = (date: string): string =>
  new Date(`${date}T23:59:59.999`).toISOString();

const INPUT_CLASS =
  "w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition text-sm text-stone-800 dark:text-stone-100";

const BACK_LINK_CLASS =
  "inline-flex items-center gap-2 px-4 py-2 text-sm rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none";

function RegisterReportContent() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";

  const { report, pending } = useAppSelector((s) => s.cashRegister);

  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  const [fromInput, setFromInput] = useState(() => toDateInput(fromParam));
  const [toInput, setToInput] = useState(() => toDateInput(toParam));
  const [pageState, setPageState] = useState<PageState>("loading");
  const [errorMessage, setErrorMessage] = useState("");

  // Keep the inputs in sync when the URL changes (back/forward, shared link).
  useEffect(() => {
    setFromInput(toDateInput(fromParam));
    setToInput(toDateInput(toParam));
  }, [fromParam, toParam]);

  useEffect(() => {
    if (!id) {
      setPageState("not-found");
      return;
    }
    setPageState("loading");
    dispatch(
      getRegisterReport({
        id,
        from: fromParam ?? undefined,
        to: toParam ?? undefined,
      }),
    )
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        const status = (err as { statusCode?: number } | null)?.statusCode;
        if (status === 404) {
          setPageState("not-found");
        } else {
          setErrorMessage(getApiMessage(err, "دریافت گزارش صندوق انجام نشد"));
          setPageState("error");
        }
      });
    return () => {
      dispatch(clearRegisterReport());
    };
  }, [dispatch, id, fromParam, toParam]);

  const applyFilters = () => {
    const next = new URLSearchParams();
    if (fromInput) next.set("from", toIsoStart(fromInput));
    if (toInput) next.set("to", toIsoEnd(toInput));
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  };

  const clearFilters = () => {
    router.replace(pathname);
  };

  const retry = () => {
    setPageState("loading");
    dispatch(
      getRegisterReport({
        id,
        from: fromParam ?? undefined,
        to: toParam ?? undefined,
      }),
    )
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        const status = (err as { statusCode?: number } | null)?.statusCode;
        if (status === 404) {
          setPageState("not-found");
        } else {
          setErrorMessage(getApiMessage(err, "دریافت گزارش صندوق انجام نشد"));
          setPageState("error");
        }
      });
  };

  if (pageState === "loading") {
    return (
      <div className="p-4 md:p-8">
        <Card className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
          در حال دریافت گزارش...
        </Card>
      </div>
    );
  }

  if (pageState === "not-found") {
    return (
      <div className="p-4 md:p-8">
        <Card className="text-center py-10 space-y-4">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            صندوقی با این شناسه پیدا نشد.
          </p>
          <Link href="/dashboard/cash-registers" className={BACK_LINK_CLASS}>
            <ArrowRight size={16} />
            بازگشت به صندوق‌ها
          </Link>
        </Card>
      </div>
    );
  }

  if (pageState === "error") {
    return (
      <div className="p-4 md:p-8">
        <Card className="text-center py-10 space-y-4">
          <p className="text-sm text-red-600 dark:text-red-400">{errorMessage}</p>
          <div className="flex justify-center gap-2 flex-wrap">
            <Button type="button" size="sm" onClick={retry}>
              تلاش مجدد
            </Button>
            <Link href="/dashboard/cash-registers" className={BACK_LINK_CLASS}>
              <ArrowRight size={16} />
              بازگشت به صندوق‌ها
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const byMethod = report?.orders.byMethod;
  const isEmpty = (report?.orders.count ?? 0) === 0;
  const gap = cashDifference(
    Number(report?.shifts.closingCash ?? 0),
    Number(report?.shifts.expectedCash ?? 0),
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100 truncate">
            گزارش صندوق{report ? ` — ${report.cashRegister.name}` : ""}
          </h1>
          {report?.cashRegister.location && (
            <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
              {report.cashRegister.location}
            </p>
          )}
        </div>
        <Link href="/dashboard/cash-registers" className={BACK_LINK_CLASS}>
          <ArrowRight size={16} />
          بازگشت به صندوق‌ها
        </Link>
      </div>

      {/* ---- summary ---- */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          icon={<Wallet className="w-5 h-5" />}
          label="جمع فروش"
          value={formatPrice(report?.orders.total)}
        />
        <StatCard
          icon={<ClipboardList className="w-5 h-5" />}
          label="تعداد سفارش‌ها"
          value={formatNumber(report?.orders.count)}
        />
        <StatCard
          icon={<Scale className="w-5 h-5" />}
          label="اختلاف صندوق (شمارش‌شده − مورد انتظار)"
          value={formatPrice(gap)}
        />
      </div>

      <Card>
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
          بازه زمانی
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col space-y-1">
            <label
              htmlFor="report-from"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              از تاریخ
            </label>
            <input
              id="report-from"
              type="date"
              value={fromInput}
              onChange={(e) => setFromInput(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex flex-col space-y-1">
            <label
              htmlFor="report-to"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              تا تاریخ
            </label>
            <input
              id="report-to"
              type="date"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>
        <div className="flex gap-2 mt-4 flex-wrap">
          <Button type="button" size="sm" onClick={applyFilters} disabled={pending}>
            {pending ? "لطفا صبر کنید..." : "اعمال فیلتر"}
          </Button>
          {(fromParam || toParam) && (
            <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
              حذف فیلتر
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            سفارش‌ها
          </h2>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={retry}
            disabled={pending}
            className="gap-2"
          >
            <RefreshCw size={16} className={pending ? "animate-spin motion-reduce:animate-none" : ""} />
            بروزرسانی
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 text-sm">
          <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-4">
            <span className="text-stone-500 dark:text-stone-400">تعداد سفارش‌ها</span>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatNumber(report?.orders.count)}
            </p>
          </div>
          <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-4">
            <span className="text-stone-500 dark:text-stone-400">جمع فروش</span>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatPrice(report?.orders.total)}
            </p>
          </div>
        </div>

        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-2">
          پول نقد صندوق
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
              <tr>
                <th className="px-4 py-3">روش پرداخت</th>
                <th className="px-4 py-3">تعداد سفارش</th>
                <th className="px-4 py-3">جمع مبلغ</th>
              </tr>
            </thead>
            <tbody>
              {isEmpty ? (
                <tr>
                  <td
                    colSpan={3}
                    className="text-center py-6 text-stone-500 dark:text-stone-400"
                  >
                    سفارشی در این بازه زمانی ثبت نشده است.
                  </td>
                </tr>
              ) : (
                <>
                  <tr className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none">
                    <td className="px-4 py-3 text-stone-800 dark:text-stone-100">نقدی</td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatNumber(byMethod?.cash.orders)}
                    </td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatPrice(byMethod?.cash.total)}
                    </td>
                  </tr>
                  <tr className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none">
                    <td className="px-4 py-3 text-stone-800 dark:text-stone-100">کارتی</td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatNumber(byMethod?.card.orders)}
                    </td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatPrice(byMethod?.card.total)}
                    </td>
                  </tr>
                  <tr className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none">
                    <td className="px-4 py-3 text-stone-800 dark:text-stone-100">نامشخص</td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatNumber(byMethod?.unknown.orders)}
                    </td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatPrice(byMethod?.unknown.total)}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
          فروش اعتباری (نسیه)
        </h2>
        <p className="text-sm text-stone-500 dark:text-stone-400 mt-1 mb-4">
          مبلغ اعتباری وارد صندوق نمی‌شود و از پول نقد صندوق جداست.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-4">
            <span className="text-stone-500 dark:text-stone-400">تعداد سفارش اعتباری</span>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatNumber(byMethod?.credit.orders)}
            </p>
          </div>
          <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-4">
            <span className="text-stone-500 dark:text-stone-400">جمع مبلغ اعتباری</span>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatPrice(byMethod?.credit.total)}
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
          شیفت‌ها
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
          <div>
            <span className="text-stone-500 dark:text-stone-400">تعداد جلسات</span>
            <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatNumber(report?.shifts.sessions)}
            </p>
          </div>
          <div>
            <span className="text-stone-500 dark:text-stone-400">موجودی اولیه</span>
            <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatPrice(report?.shifts.openingCash)}
            </p>
          </div>
          <div>
            <span className="text-stone-500 dark:text-stone-400">موجودی شمارش‌شده</span>
            <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatPrice(report?.shifts.closingCash)}
            </p>
          </div>
          <div>
            <span className="text-stone-500 dark:text-stone-400">موجودی مورد انتظار</span>
            <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatPrice(report?.shifts.expectedCash)}
            </p>
          </div>
          <div>
            <span className="text-stone-500 dark:text-stone-400">اختلاف</span>
            <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
              {formatPrice(report?.shifts.discrepancy)}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default function RegisterReportPage() {
  return (
    <Suspense
      fallback={
        <div className="p-4 md:p-8">
          <Card className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت گزارش...
          </Card>
        </div>
      }
    >
      <RegisterReportContent />
    </Suspense>
  );
}
