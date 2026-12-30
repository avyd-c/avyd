"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  CookingPot,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { KitchenTicket } from "@/components/kitchen/KitchenTicket";
import { classifyLoad, isPermissionDenied, loadErrorMessage } from "@/features/dashboard/load-state";
import { orderStatusToTone, paginate } from "@/features/order/board";
import {
  KITCHEN_COLUMNS,
  KITCHEN_POLL_MS,
  advanceReadyCue,
  groupKitchenTickets,
  initialReadyCue,
  kitchenColumnCounts,
  sortStations,
} from "@/features/kitchen/board";
import type { ReadyCueState } from "@/features/kitchen/board";
import {
  useKitchenLive,
  useOnlineStatus,
  useSecondsSinceServer,
} from "@/features/kitchen/use-kitchen-live";
import { playReadyChime } from "@/features/kitchen/sound";
import {
  getKitchenOrders,
  markKitchenOrderReady,
} from "@/store/kitchen/action";
import { getStations } from "@/store/station/action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess, notifyWarning } from "@/libs/toast";
import { statusOf } from "@/features/order/live-feed";
import {
  canUseCapability,
  isOwnerRole,
} from "@/features/employee/capabilities";

const PAGE_SIZE = 30;

const COLUMN_ICON = {
  confirmed: ClipboardList,
  preparing: ChefHat,
  ready: CheckCircle2,
} as const;

/**
 * The kitchen display (#203) — a kiosk-friendly board of the three kitchen
 * columns (confirmed / preparing / ready), oldest ticket first, with the
 * server-computed prep timer and the one move the kitchen route allows:
 * `preparing → ready`.
 *
 * Dark by design in both themes: a kitchen screen is read from a distance in a
 * bright room, so the whole page scopes `dark` on itself and every child keeps
 * its normal `dark:` pairs. Modals and toasts are portalled out of this
 * subtree and stay in the app theme.
 */
export default function KitchenPage() {
  const dispatch = useAppDispatch();
  const {
    orders,
    total,
    version,
    pending,
    error,
    markingId,
  } = useAppSelector((s) => s.kitchen);
  const stations = useAppSelector((s) => s.station.items);
  const user = useAppSelector((s) => s.user.user);
  const canManage = isOwnerRole(user?.role);
  const canAdvanceReady = canUseCapability(user, "kitchen:write");

  const [stationId, setStationId] = useState("");
  const [page, setPage] = useState(1);
  const [soundOn, setSoundOn] = useState(true);
  const [readyCue, setReadyCue] = useState<string[]>([]);
  // The raw rejection, not the slice's SerializedError: only the envelope
  // carries the 403 status the shared ErrorState reads.
  const [loadError, setLoadError] = useState<unknown>(undefined);

  const online = useOnlineStatus();
  const extraSeconds = useSecondsSinceServer(version);

  /**
   * One queue read. Returns a rejecting promise on failure so the poller can
   * back off, and keeps the raw error for the permission-denied branch.
   */
  const load = useCallback(() => {
    return dispatch(
      getKitchenOrders({
        stationId: stationId || undefined,
        page,
        limit: PAGE_SIZE,
      })
    )
      .unwrap()
      .then((res) => {
        setLoadError(undefined);
        return res;
      })
      .catch((err) => {
        setLoadError(err);
        throw err;
      });
  }, [dispatch, stationId, page]);

  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  // The board polls the same read; there is no WebSocket by documented decision.
  // A 403 cannot be fixed by asking again, so the poller stops on it.
  useKitchenLive({ onPoll: load, enabled: !isPermissionDenied(loadError) });

  // Station names for the filter. A kitchen token can read them
  // (`kitchen:read`); a failure only empties the filter, never the board.
  useEffect(() => {
    void dispatch(getStations({ limit: 100, isActive: true }))
      .unwrap()
      .catch(() => {});
  }, [dispatch]);

  const groups = useMemo(() => groupKitchenTickets(orders), [orders]);
  const counts = useMemo(() => kitchenColumnCounts(orders), [orders]);
  const stationOptions = useMemo(() => sortStations(stations), [stations]);
  const { totalPages, safePage } = paginate(total, page, PAGE_SIZE);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  /*
    Ready cue: a ticket that just entered the ready column gets a banner and a
    chime. The first SERVER answer only seeds the set (an order that was
    already ready did not "become" ready) — `version` is 0 until then, and
    `advanceReadyCue` keeps the warm flag across answers. Announced ids are
    kept for the session, so switching the station filter never re-announces
    an old ticket, and a second event appends to the banner instead of
    replacing the first one within its 10-second life.
  */
  const readyCueState = useRef<ReadyCueState>(initialReadyCue());
  useEffect(() => {
    if (version === 0) return;
    const { next, fresh } = advanceReadyCue(readyCueState.current, orders);
    readyCueState.current = next;
    if (fresh.length === 0) return;
    setReadyCue((previous) => [
      ...previous,
      ...orders
        .filter((order) => fresh.includes(order.id))
        .map((order) => order.orderNumber),
    ]);
    if (soundOn) playReadyChime();
  }, [orders, version, soundOn]);

  useEffect(() => {
    if (readyCue.length === 0) return;
    const timer = setTimeout(() => setReadyCue([]), 10_000);
    return () => clearTimeout(timer);
  }, [readyCue]);

  const advance = async (orderId: string) => {
    if (!canAdvanceReady) return;
    try {
      const res = await dispatch(
        markKitchenOrderReady({ orderId, to: "ready" })
      ).unwrap();
      notifySuccess(res.message, "سفارش آماده شد");
      // The marked ticket's column and timer are re-read from the server
      // instead of trusting the local patch: another writer may have moved it.
      void load().catch(() => {});
    } catch (err) {
      // The action is hidden without `kitchen:write`; keep the 403 hint as a
      // defensive fallback for a grant revoked while the screen is open.
      if (statusOf(err) === 403) {
        notifyWarning(
          "دسترسی اعلام آمادگی برای این حساب فعال نیست. از مالک بخواهید دسترسی آشپزخانه را بدهد."
        );
        return;
      }
      notifyError(err);
    }
  };

  const loadState = classifyLoad({
    pending,
    error: loadError ?? error,
    count: orders.length,
  });

  const retry = () => void load().catch(() => {});

  return (
    <div className="dark min-h-full space-y-4 rounded-2xl border border-stone-200 bg-sand-50 p-3 text-stone-900 sm:p-4 md:p-5 dark:border-white/10 dark:bg-night-900 dark:text-stone-100">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-stone-900 md:text-2xl dark:text-white">
            <CookingPot className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span className="truncate">نمایش آشپزخانه</span>
          </h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            {formatNumber(total)} سفارش در صف · به‌روزرسانی هر{" "}
            {formatNumber(KITCHEN_POLL_MS / 1000)} ثانیه
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={stationId}
            onChange={(event) => {
              setStationId(event.target.value);
              setPage(1);
            }}
            aria-label="فیلتر ایستگاه"
            className="min-h-11 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 transition focus:ring-2 focus:ring-ember-500 focus:outline-none motion-reduce:transition-none sm:w-44 dark:border-white/10 dark:bg-night-800 dark:text-stone-100"
          >
            <option value="">همه ایستگاه‌ها</option>
            {stationOptions.map((station) => (
              <option key={station.id ?? station.name} value={station.id}>
                {station.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={retry}
            disabled={pending}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm text-stone-700 transition hover:border-ember-500 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-200 dark:hover:border-ember-500"
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={pending ? "animate-spin motion-reduce:animate-none" : ""}
            />
            به‌روزرسانی
          </button>

          <button
            type="button"
            onClick={() => setSoundOn((on) => !on)}
            aria-pressed={soundOn}
            aria-label={soundOn ? "قطع صدای اعلام آمادگی" : "فعال‌کردن صدای اعلام آمادگی"}
            title={soundOn ? "قطع صدای اعلام آمادگی" : "فعال‌کردن صدای اعلام آمادگی"}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 transition hover:border-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-200 dark:hover:border-ember-500"
          >
            {soundOn ? (
              <Bell size={16} aria-hidden="true" />
            ) : (
              <BellOff size={16} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {soundOn ? "صدا روشن" : "صدا خاموش"}
            </span>
          </button>

          {canManage && (
            <Link
              href="/dashboard/kitchen/stations"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm text-stone-700 transition hover:border-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-200 dark:hover:border-ember-500"
            >
              <Settings size={16} aria-hidden="true" />
              مدیریت ایستگاه‌ها
            </Link>
          )}
        </div>
      </header>

      {readyCue.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-2xl border border-green-500/30 bg-green-100 px-4 py-3 text-green-800 dark:border-green-400/30 dark:bg-green-500/15 dark:text-green-200"
        >
          <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <BellRing
              size={18}
              aria-hidden="true"
              className="shrink-0 animate-bounce motion-reduce:animate-none"
            />
            <span className="min-w-0">
              سفارش آماده شد:{" "}
              <span dir="ltr" className="font-bold">
                {readyCue.join("، ")}
              </span>
            </span>
          </span>
          <button
            type="button"
            onClick={() => setReadyCue([])}
            aria-label="بستن اعلان آمادگی"
            className="min-h-11 min-w-11 shrink-0 grid place-items-center rounded-lg hover:bg-green-500/10 transition-colors motion-reduce:transition-none"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {!online && (
        <StaleNotice message="اتصال قطع است؛ به‌روزرسانی تا برقراری اتصال متوقف می‌شود." />
      )}

      {loadState === "error" ? (
        <Card>
          <ErrorState
            error={loadError ?? error}
            message={loadErrorMessage(
              loadError ?? error,
              "دریافت صف آشپزخانه انجام نشد"
            )}
            onRetry={retry}
          />
        </Card>
      ) : loadState === "loading" ? (
        <Card>
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-stone-500 dark:text-stone-400">
            <RefreshCw
              size={16}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
            در حال دریافت صف آشپزخانه...
          </p>
        </Card>
      ) : loadState === "empty" ? (
        <Card>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-ember-100 text-ember-700 dark:bg-ember-500/15 dark:text-ember-100">
              <ChefHat size={24} aria-hidden="true" />
            </span>
            <p className="font-medium text-stone-800 dark:text-stone-100">
              صف آشپزخانه خالی است
            </p>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              سفارش‌های تاییدشده، در حال آماده‌سازی و آماده اینجا نمایش داده
              می‌شوند.
            </p>
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              بررسی مجدد
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {loadState === "stale" && <StaleNotice onRetry={retry} />}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
            {KITCHEN_COLUMNS.map((column) => {
              const Icon = COLUMN_ICON[column.status];
              return (
                <section
                  key={column.status}
                  aria-labelledby={`kitchen-column-${column.status}`}
                  className="flex min-w-0 flex-col rounded-2xl border border-stone-200 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5"
                >
                  <header className="mb-3 flex items-center justify-between gap-2">
                    <h2
                      id={`kitchen-column-${column.status}`}
                      className="flex min-w-0 items-center gap-2 text-sm font-bold text-stone-800 dark:text-stone-100"
                    >
                      <Icon size={18} aria-hidden="true" className="shrink-0" />
                      <span className="truncate">{column.label}</span>
                    </h2>
                    <div className="flex shrink-0 items-center gap-2">
                      {/* The queue is paged: this number is the column on the
                          current page, not the tenant's whole column. */}
                      <span className="text-xs text-stone-500 dark:text-stone-400">
                        در این صفحه
                      </span>
                      <Badge tone={orderStatusToTone(column.status)}>
                        {formatNumber(counts[column.status])}
                      </Badge>
                    </div>
                  </header>

                  <div className="flex flex-col gap-3">
                    {groups[column.status].map((order) => (
                      <KitchenTicket
                        key={order.id}
                        order={order}
                        extraSeconds={extraSeconds}
                        marking={markingId === order.id}
                        busy={markingId !== null}
                        canAdvanceReady={canAdvanceReady}
                        onMarkReady={(id) => void advance(id)}
                      />
                    ))}
                    {groups[column.status].length === 0 && (
                      <p className="rounded-xl border border-dashed border-stone-200 py-6 text-center text-xs text-stone-500 dark:border-white/10 dark:text-stone-400">
                        سفارشی در این ستون نیست
                      </p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
