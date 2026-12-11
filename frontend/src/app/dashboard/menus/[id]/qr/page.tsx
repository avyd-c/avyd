"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer, QrCode, RefreshCw } from "lucide-react";
import { Card } from "@/components/Card";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenu } from "@/store/menu/action";
import { markQrSeen } from "@/store/ui/uiSlice";
import { getPublicMenuUrl } from "@/libs/menu-image";
import {
  MAX_QR_TABLES,
  menuTableUrl,
  qrImageSrc,
  qrPageState,
  tableNumbers,
} from "@/features/menu/qr";

const QR_GRID =
  "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2";

/**
 * One printable table card. Owns only the external QR image's failure flag:
 * when api.qrserver.com cannot answer, the card degrades to an explanatory
 * placeholder that still carries the raw menu URL instead of a broken image.
 */
function TableQrCard({
  table,
  businessName,
  href,
  absolute,
}: {
  table: number;
  businessName: string;
  href: string;
  absolute: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = qrImageSrc(absolute);

  return (
    <Card className="print:shadow-none print:border print:break-inside-avoid">
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 print:text-stone-900 truncate w-full">
          {businessName}
        </p>
        <p className="text-lg font-bold text-ember-600 dark:text-ember-200 print:text-ember-700">
          میز {table}
        </p>
        {failed || !src ? (
          <div className="flex h-[180px] w-[180px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 dark:border-white/20 bg-stone-50 dark:bg-white/5 p-3">
            <QrCode
              size={32}
              className="text-stone-400 dark:text-stone-500 print:text-stone-700"
            />
            <p className="text-xs leading-relaxed text-stone-500 dark:text-stone-400 print:text-stone-700">
              سرویس تصویر QR در دسترس نیست؛ آدرس زیر را باز کنید.
            </p>
            <p
              dir="ltr"
              className="text-xs text-stone-700 dark:text-stone-300 print:text-stone-900 break-all"
            >
              {absolute || href}
            </p>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={`QR میز ${table}`}
            width={180}
            height={180}
            className="rounded-lg"
            onError={() => setFailed(true)}
          />
        )}
        <p
          dir="ltr"
          className="text-xs text-stone-500 dark:text-stone-400 print:text-stone-700 break-all"
        >
          {href}
        </p>
      </div>
    </Card>
  );
}

export default function MenuQrPage() {
  const params = useParams();
  const id = (params?.id as string) ?? "";
  const dispatch = useAppDispatch();
  const menu = useAppSelector((state) => state.menu.menu);
  const pending = useAppSelector((state) => state.menu.pending);
  const error = useAppSelector((state) => state.menu.error);
  const [count, setCount] = useState(4);

  useEffect(() => {
    if (id) dispatch(getMenu(id));
  }, [dispatch, id]);

  // The dashboard's first-run QR step is only honest if opening this page is
  // what completes it; the flag lives in the persisted `ui` slice, so the
  // dispatch is idempotent and survives reloads.
  useEffect(() => {
    dispatch(markQrSeen());
  }, [dispatch]);

  const state = qrPageState({ menu, menuId: id, pending, error });
  const slug = state === "ready" ? menu?.slug ?? "" : "";
  const businessName = state === "ready" ? menu?.name ?? "" : "";
  const tables = tableNumbers(count);
  // The QR cards only render once the menu arrived through an effect, so the
  // origin is always readable here; the guard keeps the server render honest.
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const retry = () => {
    if (id) dispatch(getMenu(id));
  };

  const print = () => {
    if (state !== "ready" || typeof window === "undefined") return;
    window.print();
  };

  return (
    <div className="space-y-6 print:space-y-2">
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
          <QrCode size={20} className="text-ember-600 dark:text-ember-200" />
          کارت QR میزها
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <label
            htmlFor="qr-table-count"
            className="text-sm text-stone-700 dark:text-stone-300"
          >
            تعداد میز
          </label>
          <input
            id="qr-table-count"
            type="number"
            min={1}
            max={MAX_QR_TABLES}
            value={count}
            onChange={(e) =>
              setCount(
                Math.max(
                  1,
                  Math.min(Number(e.target.value) || 1, MAX_QR_TABLES)
                )
              )
            }
            className="w-20 py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm focus:ring-2 focus:ring-ember-500 focus:outline-none"
          />
          <Button onClick={print} size="sm" disabled={state !== "ready"}>
            <Printer size={16} className="ms-1" />
            چاپ / دانلود PDF
          </Button>
        </div>
      </div>

      {state === "loading" && (
        <div className={QR_GRID} aria-busy="true">
          {tables.map((n) => (
            <Card key={n} className="animate-pulse motion-reduce:animate-none">
              <div className="flex flex-col items-center gap-3">
                <div className="h-4 w-32 rounded bg-stone-100 dark:bg-white/10" />
                <div className="h-6 w-12 rounded bg-stone-100 dark:bg-white/10" />
                <div className="h-[180px] w-[180px] rounded-lg bg-stone-100 dark:bg-white/10" />
                <div className="h-3 w-40 rounded bg-stone-100 dark:bg-white/10" />
              </div>
            </Card>
          ))}
          <p className="sm:col-span-2 lg:col-span-3 text-center text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت...
          </p>
        </div>
      )}

      {state === "error" && (
        <Card>
          <div className="flex flex-col items-start gap-3">
            <p
              role="alert"
              className="text-sm text-red-600 dark:text-red-400"
            >
              دریافت اطلاعات منو انجام نشد.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              <RefreshCw size={14} className="me-1" />
              تلاش دوباره
            </Button>
          </div>
        </Card>
      )}

      {state === "ready" && (
        <div className={QR_GRID}>
          {tables.map((n) => (
            <TableQrCard
              key={`${slug}-${n}`}
              table={n}
              businessName={businessName}
              href={getPublicMenuUrl(slug, n)}
              absolute={menuTableUrl(origin, slug, n)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
