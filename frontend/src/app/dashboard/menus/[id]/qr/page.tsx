"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer, QrCode } from "lucide-react";
import { Card } from "@/components/Card";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenu } from "@/store/menu/action";
import { markQrSeen } from "@/store/ui/uiSlice";
import { getPublicMenuUrl } from "@/libs/menu-image";

export default function MenuQrPage() {
  const params = useParams();
  const id = params?.id as string;
  const dispatch = useAppDispatch();
  const menu = useAppSelector((state) => state.menu.menu);
  const pending = useAppSelector((state) => state.menu.pending);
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

  const slug = menu?.slug ?? "";
  const businessName = menu?.name ?? "";

  const tables = Array.from({ length: Math.max(1, Math.min(count, 100)) }, (_, i) => i + 1);

  const print = () => {
    if (typeof window !== "undefined") window.print();
  };

  return (
    <div className="space-y-6 print:space-y-2">
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
          <QrCode size={20} className="text-ember-600" />
          کارت QR میزها
        </h2>
        <div className="flex items-center gap-2">
          <label className="text-sm text-stone-700 dark:text-stone-300">تعداد میز</label>
          <input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(Number(e.target.value) || 1)}
            className="w-20 py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm"
          />
          <Button onClick={print} size="sm">
            <Printer size={16} className="ms-1" />
            چاپ / دانلود PDF
          </Button>
        </div>
      </div>

      {pending && !menu && (
        <p className="text-center py-6 text-stone-500 dark:text-stone-400">در حال دریافت...</p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2">
        {tables.map((n) => {
          const href = getPublicMenuUrl(slug, n);
          const absolute =
            typeof window !== "undefined" ? `${window.location.origin}${href}` : href;
          const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
            absolute
          )}`;
          return (
            <Card key={n} className="print:shadow-none print:border print:break-inside-avoid">
              <div className="flex flex-col items-center gap-3 text-center">
                <p className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate w-full">
                  {businessName}
                </p>
                <p className="text-lg font-bold text-ember-600">میز {n}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrSrc} alt={`QR میز ${n}`} width={180} height={180} className="rounded-lg" />
                <p dir="ltr" className="text-xs text-stone-500 dark:text-stone-400 break-all">
                  {href}
                </p>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
