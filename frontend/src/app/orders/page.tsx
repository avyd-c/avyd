"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  History,
  Trash2,
} from "lucide-react";
import { formatRecordedAtFor } from "@/features/order/constants";
import {
  readOrders,
  removeOrder,
  type StoredOrder,
} from "@/features/order/order-store";
import {
  readLastMenuSlug,
  resolveBackMenuSlug,
} from "@/features/menu/last-menu-store";
import { OrderThemeShell, orderThemeTokens } from "@/features/order/theme";
import type { MenuThemeId } from "@/features/menu/themes";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  PublicStringsProvider,
  usePublicStrings,
} from "@/features/i18n/public-strings-context";
import { formatPriceFor } from "@/libs/price";

/** `localStorage` can only be read after mount, so the first pass is a stub. */
type ListState = "loading" | "ready" | "error";

/**
 * One order card. It renders in *that order's* language, not the page's: the
 * page follows the newest order's theme and direction, while every card carries
 * its own `lang` — an order placed against an English menu stays English after
 * a Persian order is placed against a Persian one.
 *
 * The per-card language arrives through its own `PublicStringsProvider`, so the
 * body reads `usePublicStrings()` like every other customer surface instead of
 * reaching for `publicStrings()` directly.
 */
function OrderCard({
  order,
  onRemove,
}: {
  order: StoredOrder;
  onRemove: (id: string) => void;
}) {
  return (
    <PublicStringsProvider lang={order.lang}>
      <OrderCardBody order={order} onRemove={onRemove} />
    </PublicStringsProvider>
  );
}

function OrderCardBody({
  order,
  onRemove,
}: {
  order: StoredOrder;
  onRemove: (id: string) => void;
}) {
  const { lang, dir: cardDir, strings: s } = usePublicStrings();
  const tokens = orderThemeTokens(order.theme);
  // Directional glyphs have to follow the text direction: `ChevronLeft` is
  // "forward" in RTL and "back" in LTR, so an English card in a Persian page
  // would otherwise point its links the wrong way.
  const Forward = cardDir === "rtl" ? ChevronLeft : ChevronRight;

  return (
    <article
      dir={cardDir}
      className={`rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-sm p-5 space-y-3`}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1 space-y-1">
          <p className={`text-xs ${tokens.muted}`}>{s.orders_number_label}</p>
          <p className={`text-lg font-bold ${tokens.heading}`}>
            <span dir="ltr">{order.orderNumber || "—"}</span>
          </p>
        </div>
        <span
          className={`text-base font-semibold whitespace-nowrap ${tokens.accent}`}
        >
          {formatPriceFor(lang, order.total)}
        </span>
      </div>

      <p className={`text-xs ${tokens.faint}`}>
        {formatRecordedAtFor(lang, order.createdAt)}
      </p>

      <div className="flex items-center gap-3 pt-1 flex-wrap">
        <span
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm ${tokens.muted}`}
        >
          {s.orders_track_note}
        </span>
        {order.slug && (
          <Link
            href={`/menu/${encodeURIComponent(order.slug)}`}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm ${tokens.page} ${tokens.text} border ${tokens.fieldBorder} transition hover:opacity-80`}
          >
            {s.common_back_to_menu}
            <Forward size={16} />
          </Link>
        )}
        <button
          type="button"
          onClick={() => onRemove(order.id)}
          aria-label={s.orders_remove}
          title={s.orders_remove}
          className={`w-9 h-9 grid place-items-center rounded-lg transition cursor-pointer ms-auto shrink-0 ${tokens.error} hover:opacity-80`}
        >
          <Trash2 size={18} />
        </button>
      </div>
    </article>
  );
}

/**
 * "My orders" — the orders placed from *this* browser, as display metadata
 * only. No credential is stored here (#130): the public `cancelToken` lives
 * in memory at checkout and in the track URL, so a history entry links by id
 * and tracking an old entry needs its original link.
 *
 * Storage is still local, so the page owns a real `loading` / `ready` /
 * `error` state machine: "no orders" (empty) is distinct from "could not
 * read" (error with retry).
 */
export default function MyOrdersPage() {
  const [state, setState] = useState<ListState>("loading");
  const [orders, setOrders] = useState<StoredOrder[]>([]);
  const [lastMenuSlug, setLastMenuSlug] = useState<string | null>(null);

  // `readOrders()` reads `window.localStorage`, so it must never run during
  // render: the first client render has to match the server markup, and SSR
  // would throw. Hence the explicit `loading` state. A storage failure is an
  // `error` state, not an empty history.
  const refresh = useCallback(() => {
    const { orders: stored, error } = readOrders();
    setOrders(stored);
    setLastMenuSlug(readLastMenuSlug());
    setState(error ? "error" : "ready");
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleRemove = useCallback(
    (id: string) => {
      removeOrder(id);
      refresh();
    },
    [refresh]
  );

  // Orders from different menus can carry different themes and languages; the
  // page itself follows the newest one and every card keeps its own.
  const theme = orders[0]?.theme ?? "classic";
  const pageLang = orders[0]?.lang ?? "fa";

  return (
    <OrderThemeShell theme={theme}>
      <PublicStringsProvider lang={pageLang}>
        <OrdersContent
          state={state}
          orders={orders}
          lastMenuSlug={lastMenuSlug}
          onRemove={handleRemove}
          onRetry={refresh}
          theme={theme}
        />
      </PublicStringsProvider>
    </OrderThemeShell>
  );
}

function OrdersContent({
  state,
  orders,
  lastMenuSlug,
  onRemove,
  onRetry,
  theme,
}: {
  state: ListState;
  orders: StoredOrder[];
  lastMenuSlug: string | null;
  onRemove: (id: string) => void;
  onRetry: () => void;
  theme: MenuThemeId;
}) {
  const { dir, strings: s } = usePublicStrings();
  const tokens = orderThemeTokens(theme);
  // Back returns to the menu this visitor was last using (falling back to the
  // newest order's menu), not the marketing home page. Home only remains when
  // no menu slug is known at all.
  const backSlug = resolveBackMenuSlug(orders, lastMenuSlug);
  const backHref = backSlug ? `/menu/${encodeURIComponent(backSlug)}` : "/";
  const backLabel = backSlug ? s.common_back_to_menu : s.common_back_home;
  // Deleting from history is destructive, so the trash button only arms the
  // ConfirmDialog; the actual removal happens on confirm.
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const confirmRemove = () => {
    if (confirmingId) onRemove(confirmingId);
    setConfirmingId(null);
  };
  // The back link points back: `ArrowRight` in RTL, `ArrowLeft` in LTR.
  const BackIcon = dir === "rtl" ? ArrowRight : ArrowLeft;

  if (state === "loading") {
    return (
      <div
        dir={dir}
        aria-busy="true"
        className={`min-h-dvh flex items-center justify-center text-sm ${tokens.muted}`}
      >
        {s.orders_loading}
      </div>
    );
  }

  if (state === "error") {
    return (
      <main
        dir={dir}
        className="min-h-dvh flex items-center justify-center p-4"
      >
        <div
          className={`w-full max-w-md rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-sm p-8 text-center space-y-4`}
        >
          <h1 className={`text-lg font-bold ${tokens.heading}`}>
            {s.menu_error_title}
          </h1>
          <p className={`text-sm ${tokens.muted}`}>{s.menu_error_body}</p>
          <button
            type="button"
            onClick={onRetry}
            className={`inline-flex items-center justify-center px-5 py-2 rounded-xl text-sm transition ${tokens.accentSolid} cursor-pointer`}
          >
            {s.common_retry}
          </button>
        </div>
      </main>
    );
  }

  if (orders.length === 0) {
    return (
      <main
        dir={dir}
        className="min-h-dvh flex items-center justify-center p-4"
      >
        <div
          className={`w-full max-w-md rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-sm p-8 text-center space-y-4`}
        >
          <span
            className={`w-14 h-14 rounded-full ${tokens.field} border ${tokens.fieldBorder} ${tokens.accent} flex items-center justify-center mx-auto`}
          >
            <History size={24} />
          </span>
          <h1 className={`text-lg font-bold ${tokens.heading}`}>
            {s.orders_my}
          </h1>
          <p className={`text-sm ${tokens.muted}`}>{s.orders_empty_short}</p>
          <p className={`text-xs ${tokens.faint} leading-relaxed`}>
            {s.orders_empty_body}
          </p>
          <Link
            href={backHref}
            className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm transition ${tokens.accentSolid} focus:outline-none focus:ring-2 ${tokens.focusRing}`}
          >
            {backLabel}
            <BackIcon size={16} />
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main dir={dir} className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div className="flex justify-center">
        <Link
          href={backHref}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm ${tokens.page} ${tokens.text} border ${tokens.fieldBorder} transition motion-reduce:transition-none hover:opacity-80 focus:outline-none focus:ring-2 ${tokens.focusRing}`}
        >
          {backLabel}
          <BackIcon size={16} />
        </Link>
      </div>

      <header className="text-center space-y-2">
        <h1 className={`text-2xl font-bold ${tokens.heading}`}>
          {s.orders_my}
        </h1>
        <p className={`text-sm ${tokens.muted}`}>{s.orders_list_subtitle}</p>
      </header>

      <ul className="space-y-4">
        {orders.map((order) => (
          <li key={order.id}>
            <OrderCard order={order} onRemove={setConfirmingId} />
          </li>
        ))}
      </ul>

      <p className={`text-center text-xs ${tokens.faint}`}>
        {s.orders_remove_note}
      </p>

      <ConfirmDialog
        isOpen={confirmingId !== null}
        title={s.orders_remove}
        description={s.orders_remove_note}
        confirmText={s.orders_remove}
        cancelText={s.common_cancel}
        pending={false}
        onConfirm={confirmRemove}
        onCancel={() => setConfirmingId(null)}
      />
    </main>
  );
}
