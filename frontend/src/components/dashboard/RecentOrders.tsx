import Link from "next/link";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import {
  formatFaDateTime,
  orderStatusLabel,
} from "@/features/order/constants";
import { orderStatusToTone } from "@/features/order/board";
import { formatPrice } from "@/libs/price";
import type { OrderType } from "@/store/order/orderSlice";

export interface RecentOrdersProps {
  orders: OrderType[];
  pending: boolean;
  error: boolean;
}

/**
 * The five newest orders as a table on desktop and as cards on a phone.
 *
 * Both layouts read the same rows and the same state message, so the pending /
 * error / empty copy cannot drift between them. A refresh that fails while
 * rows are already on screen keeps the rows; the message is only for an empty
 * list.
 */
export default function RecentOrders({
  orders,
  pending,
  error,
}: RecentOrdersProps) {
  const empty = orders.length === 0;
  const stateMessage = pending
    ? "در حال دریافت..."
    : error
      ? "دریافت سفارش‌ها ناموفق بود."
      : "سفارشی ثبت نشده است.";

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-bold text-stone-900 dark:text-stone-100">
          آخرین سفارش‌ها
        </h3>
        <Link
          href="/dashboard/orders"
          className="text-sm text-espresso-700 transition hover:underline motion-reduce:transition-none dark:text-caramel-300"
        >
          مشاهده همه
        </Link>
      </div>

      {/* Desktop: the board's own table vocabulary. */}
      <Card className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm text-right">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-white/10 dark:text-stone-400">
            <tr>
              <th className="px-4 py-3">شماره</th>
              <th className="px-4 py-3">مشتری</th>
              <th className="px-4 py-3">وضعیت</th>
              <th className="px-4 py-3">مبلغ</th>
              <th className="px-4 py-3">زمان</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr
                key={order.id}
                className="border-b border-stone-100 transition-colors hover:bg-stone-50 motion-reduce:transition-none dark:border-white/5 dark:hover:bg-white/5"
              >
                <td className="px-4 py-3">
                  <span
                    dir="ltr"
                    className="block font-medium text-stone-900 dark:text-stone-100"
                  >
                    {order.orderNumber}
                  </span>
                </td>
                <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                  {order.customerName || "—"}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={orderStatusToTone(order.status)}>
                    {orderStatusLabel(order.status)}
                  </Badge>
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-semibold text-stone-900 dark:text-stone-100">
                  {formatPrice(order.total)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-stone-500 dark:text-stone-400">
                  {formatFaDateTime(order.createdAt)}
                </td>
              </tr>
            ))}
            {empty && (
              <tr>
                <td
                  colSpan={5}
                  className="py-6 text-center text-stone-500 dark:text-stone-400"
                >
                  {stateMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {/* Mobile: the same row as a card, so nothing needs a horizontal scroll. */}
      <Card className="md:hidden">
        {empty ? (
          <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
            {stateMessage}
          </p>
        ) : (
          <ul className="divide-y divide-stone-100 dark:divide-white/5">
            {orders.map((order) => (
              <li
                key={order.id}
                className="py-3 first:pt-0 last:pb-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span
                      dir="ltr"
                      className="block truncate text-right font-medium text-stone-900 dark:text-stone-100"
                    >
                      {order.orderNumber}
                    </span>
                    <p className="mt-1 truncate text-sm text-stone-600 dark:text-stone-300">
                      {order.customerName || "—"}
                    </p>
                  </div>
                  <Badge
                    tone={orderStatusToTone(order.status)}
                    className="shrink-0"
                  >
                    {orderStatusLabel(order.status)}
                  </Badge>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {formatPrice(order.total)}
                  </span>
                  <span className="text-stone-500 dark:text-stone-400">
                    {formatFaDateTime(order.createdAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
