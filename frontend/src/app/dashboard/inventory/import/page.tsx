"use client";

import { useEffect, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import Link from "next/link";
import { Download, FileText, Upload } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { exportInventory, importInventory } from "@/store/inventory/action";
import { getCurrentPlan } from "@/store/subscription/action";
import {
  featureGate,
  upgradeTargetForFeature,
} from "@/store/subscription/format";
import {
  clearImportResult,
} from "@/store/inventory/inventorySlice";
import {
  IMPORT_CSV_MAX_ROWS,
  parseInventoryCsvReport,
} from "@/features/inventory/import-csv";
import {
  importReasonLabel,
  importInventoryRowSchema,
  type ImportInventoryRowValues,
} from "@/features/inventory/schemas";
import type { ImportRowResult } from "@/store/inventory/inventorySlice";
import type { DsTone } from "@/libs/ds";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import Pagination from "@/components/dashboard/Pagination";
import { notifySuccess, notifyError } from "@/libs/toast";
import { formatNumber } from "@/libs/price";

const RESULT_PAGE_SIZE = 10;

const statusTones: Record<ImportRowResult["status"], DsTone> = {
  created: "success",
  updated: "info",
  failed: "danger",
};

const statusLabels: Record<ImportRowResult["status"], string> = {
  created: "ایجاد شد",
  updated: "به‌روزرسانی شد",
  failed: "ناموفق",
};

export default function InventoryImportPage() {
  const dispatch = useAppDispatch();
  const { importResult } = useAppSelector((state) => state.inventory);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const plans = useAppSelector((state) => state.subscription.plans);
  const planPending = useAppSelector((state) => state.subscription.pending);
  const [rows, setRows] = useState<ImportInventoryRowValues[]>([]);
  const [invalidCount, setInvalidCount] = useState(0);
  const [truncated, setTruncated] = useState(0);
  const [fileName, setFileName] = useState("");
  const [resultPage, setResultPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [planChecked, setPlanChecked] = useState(currentPlan !== null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      dispatch(clearImportResult());
    };
  }, [dispatch]);

  /*
    Import and export both write/read inventory, so the plan gate comes before
    the dropzone: nothing is parsed, imported or exported while `inventory` is
    off or still unknown. The snapshot is fetched once if the layout bootstrap
    has not resolved it.
  */
  useEffect(() => {
    if (currentPlan !== null || planChecked || planPending) return;
    let active = true;
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => {
        if (active) setPlanChecked(true);
      });
    return () => {
      active = false;
    };
  }, [dispatch, currentPlan, planChecked, planPending]);

  const planReady = currentPlan !== null || planChecked;
  const inventoryGate = featureGate(currentPlan?.plan.limits, "inventory");
  const inventoryAllowed = inventoryGate === "allowed";

  const retryPlan = () => {
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => setPlanChecked(true));
  };

  const results = importResult?.results ?? [];
  const summary = importResult?.summary ?? null;
  const totalPages = Math.max(
    1,
    Math.ceil(results.length / RESULT_PAGE_SIZE)
  );
  const pageResults = results.slice(
    (resultPage - 1) * RESULT_PAGE_SIZE,
    resultPage * RESULT_PAGE_SIZE
  );

  const handleFile = async (file: File | undefined) => {
    if (!file || !inventoryAllowed) return;
    try {
      const text = await file.text();
      const report = parseInventoryCsvReport(text);
      const valid: ImportInventoryRowValues[] = [];
      let invalid = 0;
      for (const candidate of report.rows) {
        const parsed = importInventoryRowSchema.safeParse(candidate);
        if (parsed.success) valid.push(parsed.data);
        else invalid += 1;
      }
      setRows(valid);
      setInvalidCount(invalid);
      setTruncated(report.truncated);
      setFileName(file.name);
      if (report.truncated > 0) {
        notifyError(
          `فقط ${IMPORT_CSV_MAX_ROWS} ردیف اول خوانده شد و ${report.truncated} ردیف نادیده گرفته شد`
        );
      } else if (valid.length === 0) {
        notifyError("ردیفی برای ارسال در فایل پیدا نشد");
      } else if (invalid > 0) {
        notifyError(`${invalid} ردیف نامعتبر نادیده گرفته شد`);
      }
    } catch {
      notifyError("خطا در خواندن فایل");
    }
  };

  const handleImport = () => {
    if (!inventoryAllowed || rows.length === 0 || importing) return;
    setImporting(true);
    dispatch(importInventory({ items: rows }))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "درون‌ریزی انجام شد");
        setResultPage(1);
      })
      .catch((err) => notifyError(err))
      .finally(() => setImporting(false));
  };

  const handleExport = () => {
    if (!inventoryAllowed) return;
    setExporting(true);
    dispatch(exportInventory())
      .unwrap()
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "inventory-export.csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        notifySuccess("فایل خروجی دانلود شد");
      })
      .catch((err) => notifyError(err))
      .finally(() => setExporting(false));
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    handleFile(e.dataTransfer.files?.[0]);
  };

  const onDropzoneKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileRef.current?.click();
    }
  };

  if (!planReady || inventoryGate !== "allowed") {
    return (
      <div className="space-y-6">
        {!planReady ? (
          <Card>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              در حال بررسی پلن اشتراک...
            </p>
          </Card>
        ) : inventoryGate === "unknown" ? (
          <Card className="space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">
              دریافت اطلاعات پلن اشتراک ناموفق بود.
            </p>
            <Button type="button" onClick={retryPlan}>
              تلاش مجدد
            </Button>
          </Card>
        ) : (
          <PlanUpgradePrompt
            title="انبارداری در پلن فعلی شما فعال نیست"
            description="درون‌ریزی و برون‌بری انبار به انبارداری وابسته‌اند؛ برای استفاده، پلن اشتراک خود را ارتقا دهید."
            requiredPlan={upgradeTargetForFeature(plans, "inventory")}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <FileText size={20} className="text-ember-600 dark:text-ember-200" />
              درون‌ریزی و برون‌بری انبار
            </h2>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-2">
              فایل را با سربرگ
              <span dir="ltr" className="mx-1 inline-block">
                itemId,name,unit,minStock,minStockUnit,description,allowNegative
              </span>
              آماده کنید. حداکثر {formatNumber(IMPORT_CSV_MAX_ROWS)} ردیف در هر
              درون‌ریزی پذیرفته می‌شود.
            </p>
          </div>
          <Link
            href="/dashboard/inventory"
            className="text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none shrink-0"
          >
            بازگشت به انبار
          </Link>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".csv"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div
          role="button"
          tabIndex={0}
          aria-label="انتخاب فایل CSV"
          onClick={() => fileRef.current?.click()}
          onKeyDown={onDropzoneKey}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 hover:border-ember-500 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none cursor-pointer p-6 text-center"
        >
          <Upload size={24} className="mx-auto text-stone-400 dark:text-stone-500" />
          <p className="mt-2 text-sm font-medium text-stone-800 dark:text-stone-100">
            فایل CSV را اینجا رها کنید یا کلیک کنید
          </p>
          {fileName ? (
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300 truncate">
              {fileName}
            </p>
          ) : (
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              فقط فایل ‎.csv
            </p>
          )}
        </div>

        {rows.length > 0 && (
          <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-4">
            <p className="text-sm text-stone-700 dark:text-stone-200">
              تعداد ردیف‌های آماده ارسال: {formatNumber(rows.length)}
              {invalidCount > 0 && ` (${formatNumber(invalidCount)} ردیف نامعتبر نادیده گرفته شد)`}
              {truncated > 0 && ` (${formatNumber(truncated)} ردیف اضافه نادیده گرفته شد)`}
            </p>
            <Button
              type="button"
              onClick={handleImport}
              disabled={rows.length === 0 || importing}
            >
              <Upload size={18} className="ml-2" />
              {importing ? "لطفا صبر کنید..." : "ثبت درون‌ریزی"}
            </Button>
          </div>
        )}

        {importing && (
          <div
            className="mt-4 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-white/10"
            role="progressbar"
            aria-label="در حال درون‌ریزی"
          >
            <div className="h-full w-full rounded-full bg-ember-500 animate-pulse motion-reduce:animate-none" />
          </div>
        )}

        {fileName && rows.length === 0 && !importing && (
          <p className="mt-6 text-sm text-center text-stone-500 dark:text-stone-400 py-4">
            ردیفی برای ارسال پیدا نشد
          </p>
        )}

        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            دریافت فایل موجودی فعلی انبار
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={handleExport}
            disabled={exporting}
          >
            <Download size={18} className="ml-2" />
            {exporting ? "لطفا صبر کنید..." : "دریافت خروجی"}
          </Button>
        </div>
      </Card>

      {summary && (
        <Card>
          <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 mb-4">
            نتیجه درون‌ریزی
          </h3>
          <p className="text-sm text-stone-600 dark:text-stone-300 mb-4">
            مجموع: {formatNumber(summary.total)} | ایجادشده:{" "}
            {formatNumber(summary.created)} | به‌روزرسانی‌شده:{" "}
            {formatNumber(summary.updated)} | ناموفق:{" "}
            {formatNumber(summary.failed)}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">ردیف</th>
                  <th className="px-4 py-3">نام</th>
                  <th className="px-4 py-3 text-center">وضعیت</th>
                  <th className="px-4 py-3">دلیل</th>
                </tr>
              </thead>
              <tbody>
                {pageResults.map((result, i) => (
                  <tr
                    key={`${result.index}-${i}`}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {formatNumber(result.index)}
                    </td>
                    <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                      {result.name || "—"}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge tone={statusTones[result.status]}>
                        {statusLabels[result.status]}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {importReasonLabel(result.reason)}
                    </td>
                  </tr>
                ))}
                {pageResults.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      ردیفی در این صفحه نیست
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <Pagination
              currentPage={resultPage}
              totalPages={totalPages}
              onPageChange={(p) => setResultPage(p)}
            />
          </div>
        </Card>
      )}
    </div>
  );
}
