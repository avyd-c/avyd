import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CreditCard,
  RefreshCw,
  ShoppingBag,
  Ticket,
  TrendingUp,
  Users,
} from "lucide-react";
import StatCard from "@/components/StatCard";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import { formatNumber, formatPrice } from "@/libs/format";

interface AnalyticsData {
  users: { total: number; active: number; newLast7Days: number };
  orders: { total: number; today: number; last7Days: number; byStatus: Record<string, number> };
  revenue: { total: number; averageOrder: number };
  subscriptions: { total: number; active: number; revenue: number; byPlan: Record<string, number> };
  discounts: { total: number; active: number };
  topCustomers: Array<{ userId: string; name: string; phonenumber: string | null; orderCount: number; revenue: number }>;
  daily: Array<{ date: string; orders: number; revenue: number }>;
}

const STATUS_LABEL: Record<string, string> = {
  pending: "در انتظار",
  confirmed: "تأیید شده",
  preparing: "در حال آماده‌سازی",
  ready: "آماده",
  served: "سرو شده",
  completed: "تکمیل شده",
  cancelled: "لغو شده",
};

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setPending(true);
    setError(null);
    try {
      const res = await api.get<ApiEnvelope<AnalyticsData>>("/admin/analytics");
      setData(unwrap(res.data));
    } catch (err) {
      setError(statusMessage(err));
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const statusEntries = data ? Object.entries(data.orders.byStatus) : [];
  const planEntries = data ? Object.entries(data.subscriptions.byPlan) : [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 className="w-5 h-5 text-ember-500 dark:text-ember-100 shrink-0" />
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
              گزارش‌ها و آمار
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={pending}
            className="inline-flex items-center gap-1 self-start sm:self-auto px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-white/5 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RefreshCw size={16} />
            به‌روزرسانی
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
          >
            <div className="flex items-center gap-2 flex-1">
              <AlertTriangle size={18} className="shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
            >
              <RefreshCw size={16} />
              تلاش مجدد
            </button>
          </div>
        )}

        {pending && !data && !error && (
          <p className="mt-4 text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت...
          </p>
        )}
      </div>

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="کل کاربران" value={formatNumber(data.users.total)} icon={<Users className="w-5 h-5" />} />
            <StatCard label="کاربران فعال" value={formatNumber(data.users.active)} icon={<Users className="w-5 h-5" />} />
            <StatCard label="کاربران جدید (۷ روز)" value={formatNumber(data.users.newLast7Days)} icon={<Users className="w-5 h-5" />} />
            <StatCard label="کل سفارش‌ها" value={formatNumber(data.orders.total)} icon={<ShoppingBag className="w-5 h-5" />} />
            <StatCard label="سفارش‌های امروز" value={formatNumber(data.orders.today)} icon={<ShoppingBag className="w-5 h-5" />} />
            <StatCard label="سفارش‌های ۷ روز" value={formatNumber(data.orders.last7Days)} icon={<ShoppingBag className="w-5 h-5" />} />
            <StatCard label="درآمد کل" value={formatPrice(data.revenue.total)} icon={<TrendingUp className="w-5 h-5" />} />
            <StatCard label="میانگین سفارش" value={formatPrice(data.revenue.averageOrder)} icon={<TrendingUp className="w-5 h-5" />} />
            <StatCard label="اشتراک‌ها" value={formatNumber(data.subscriptions.total)} icon={<CreditCard className="w-5 h-5" />} />
            <StatCard label="اشتراک‌های فعال" value={formatNumber(data.subscriptions.active)} icon={<CreditCard className="w-5 h-5" />} />
            <StatCard label="درآمد اشتراک" value={formatPrice(data.subscriptions.revenue)} icon={<CreditCard className="w-5 h-5" />} />
            <StatCard label="کدهای تخفیف فعال" value={formatNumber(data.discounts.active)} icon={<Ticket className="w-5 h-5" />} />
          </div>

          <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-3">
              وضعیت سفارش‌ها
            </h2>
            {statusEntries.length === 0 ? (
              <p className="text-center py-6 text-stone-500 dark:text-stone-400 text-sm">
                داده‌ای وجود ندارد
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {statusEntries.map(([status, count]) => (
                  <div
                    key={status}
                    className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3"
                  >
                    <div className="text-xs text-stone-500 dark:text-stone-400">
                      {STATUS_LABEL[status] ?? status}
                    </div>
                    <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                      {formatNumber(count)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-3">
              سفارش‌ها در ۷ روز اخیر
            </h2>
            <div className="overflow-x-auto rounded-xl">
              <table className="w-full min-w-[520px] text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-4 py-3">تاریخ</th>
                    <th className="px-4 py-3">تعداد</th>
                    <th className="px-4 py-3">درآمد</th>
                  </tr>
                </thead>
                <tbody>
                  {data.daily.map((row) => (
                    <tr
                      key={row.date}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300" dir="ltr">
                        {row.date}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatNumber(row.orders)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatPrice(row.revenue)}
                      </td>
                    </tr>
                  ))}
                  {data.daily.length === 0 && (
                    <tr>
                      <td
                        colSpan={3}
                        className="text-center py-6 text-stone-500 dark:text-stone-400"
                      >
                        داده‌ای وجود ندارد
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-3">
              بهترین مشتریان
            </h2>
            <div className="overflow-x-auto rounded-xl">
              <table className="w-full min-w-[640px] text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-4 py-3">نام</th>
                    <th className="px-4 py-3">شماره تلفن</th>
                    <th className="px-4 py-3">تعداد سفارش</th>
                    <th className="px-4 py-3">درآمد</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topCustomers.map((row) => (
                    <tr
                      key={row.userId}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                        {row.name}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300" dir="ltr">
                        {row.phonenumber ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatNumber(row.orderCount)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatPrice(row.revenue)}
                      </td>
                    </tr>
                  ))}
                  {data.topCustomers.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="text-center py-6 text-stone-500 dark:text-stone-400"
                      >
                        داده‌ای وجود ندارد
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-3">
              اشتراک‌ها بر اساس پلن
            </h2>
            {planEntries.length === 0 ? (
              <p className="text-center py-6 text-stone-500 dark:text-stone-400 text-sm">
                داده‌ای وجود ندارد
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {planEntries.map(([plan, count]) => (
                  <div
                    key={plan}
                    className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3"
                  >
                    <div
                      className="text-xs text-stone-500 dark:text-stone-400 truncate"
                      dir="ltr"
                    >
                      {plan}
                    </div>
                    <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                      {formatNumber(count)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
