"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  Minus,
  Pencil,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getInventoryItem,
  getInventoryTransactions,
} from "@/store/inventory/action";
import { clearCurrent } from "@/store/inventory/inventorySlice";
import type {
  InventoryTransactionType,
  StockBatchType,
} from "@/store/inventory/inventorySlice";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice } from "@/libs/price";
import type { DsTone } from "@/libs/ds";
import { notifyError } from "@/libs/toast";
import Modal from "@/components/Modal";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import Pagination from "@/components/dashboard/Pagination";
import { StockInForm } from "@/features/inventory/forms/StockInForm";
import { ConsumeForm } from "@/features/inventory/forms/ConsumeForm";
import { AdjustForm } from "@/features/inventory/forms/AdjustForm";
import { UpdateInventoryItemForm } from "@/features/inventory/forms/UpdateInventoryItemForm";
import { transactionTypeLabel } from "@/features/inventory/schemas";
import {
  baseUnitLabel,
  daysUntilExpiry,
  expiryTone,
  formatBaseQuantity,
  stockStatusLabel,
  stockTone,
  unitCostForDisplay,
} from "@/features/inventory/stock";
import { canUseCapability } from "@/features/employee/capabilities";

const LEDGER_PAGE_SIZE = 10;

/** Items carry no category field — the unit family is the grouping shown. */
const UNIT_TYPE_LABELS: Record<string, string> = {
  MASS: "جرمی",
  VOLUME: "حجمی",
  COUNT: "تعدادی",
};

/** Persian label for an expiry tone. Only neutral/warning/danger occur. */
function expiryLabel(tone: DsTone): string {
  switch (tone) {
    case "danger":
      return "منقضی‌شده";
    case "warning":
      return "نزدیک به انقضا";
    default:
      return "تازه";
  }
}

type ModalKind = "in" | "out" | "adjust" | "edit" | null;

/** A per-base cost restated per the unit the owner actually buys. */
function UnitCost({
  perBase,
  baseUnit,
}: {
  perBase: number;
  baseUnit: string;
}) {
  const cost = unitCostForDisplay(perBase, baseUnit);
  return (
    <span>
      {formatPrice(cost.value)}
      <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
        {" "}
        / {cost.unit}
      </span>
    </span>
  );
}

function ExpiryCell({ expiryDate }: { expiryDate: string }) {
  const tone = expiryTone(daysUntilExpiry(expiryDate));
  return (
    <span className="inline-flex flex-col items-center gap-1">
      <span className="text-stone-600 dark:text-stone-300">
        {formatFaDateTime(expiryDate, { monthName: true, dateOnly: true })}
      </span>
      <Badge tone={tone}>{expiryLabel(tone)}</Badge>
    </span>
  );
}

export default function InventoryDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);

  const dispatch = useAppDispatch();
  const { current, pending, transactions, transactionsTotal } =
    useAppSelector((state) => state.inventory);
  const planSnapshot = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    planSnapshot === null ||
    isFeatureAllowed(planSnapshot.plan.limits, "inventory");
  const [modal, setModal] = useState<ModalKind>(null);
  const [tab, setTab] = useState<"batches" | "ledger">("batches");
  const [ledgerPage, setLedgerPage] = useState(1);

  const load = useCallback(() => {
    if (!id) return;
    dispatch(getInventoryItem(id))
      .unwrap()
      .catch((err) => {
        notifyError(err);
        router.push("/dashboard/inventory");
      });
  }, [dispatch, id, router]);

  useEffect(() => {
    load();
    return () => {
      dispatch(clearCurrent());
    };
  }, [load, dispatch]);

  useEffect(() => {
    setLedgerPage(1);
  }, [id]);

  // The detail payload only carries the last 50 movements; the ledger tab
  // pages through the full audit trail instead of truncating it silently.
  useEffect(() => {
    if (tab !== "ledger" || !id) return;
    dispatch(
      getInventoryTransactions({
        itemId: id,
        page: ledgerPage,
        limit: LEDGER_PAGE_SIZE,
      }),
    );
  }, [dispatch, id, tab, ledgerPage]);

  const closeModal = useCallback(() => {
    setModal(null);
    // A recorded movement changes stock; refresh the item so the header
    // balance and batches never lag behind.
    if (id) {
      dispatch(getInventoryItem(id));
      if (tab === "ledger") {
        dispatch(
          getInventoryTransactions({
            itemId: id,
            page: ledgerPage,
            limit: LEDGER_PAGE_SIZE,
          }),
        );
      }
    }
  }, [dispatch, id, tab, ledgerPage]);

  const modalTitle =
    modal === "in"
      ? "ثبت ورود کالا"
      : modal === "out"
        ? "ثبت خروج کالا"
        : modal === "edit"
          ? "ویرایش آیتم انبار"
          : "اصلاح موجودی";

  // The plan gate and the detail view are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
      {current?.item.name ?? "انبارداری"}
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="انبارداری در پلن فعلی شما فعال نیست"
          description="برای استفاده از امکانات انبار، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  const stockLabelTone = current
    ? stockTone(current.item.currentStock, current.item.minStock)
    : ("neutral" as const);
  const stockLabel = stockStatusLabel(stockLabelTone);
  const ledgerTotalPages = Math.max(
    1,
    Math.ceil(transactionsTotal / LEDGER_PAGE_SIZE),
  );

  return (
    <>
      <Modal
        isOpen={canWrite && modal !== null}
        onClose={closeModal}
        title={modalTitle}
        maxWidth="max-w-md"
        mobileSheet
      >
        {modal === "in" && current && (
          <StockInForm item={current.item} onClose={closeModal} />
        )}
        {modal === "out" && current && (
          <ConsumeForm item={current.item} onClose={closeModal} />
        )}
        {modal === "adjust" && current && (
          <AdjustForm item={current.item} onClose={closeModal} />
        )}
        {modal === "edit" && current && (
          <UpdateInventoryItemForm
            item={current.item}
            onClose={closeModal}
          />
        )}
      </Modal>

      <div className="space-y-6">
        <Link
          href="/dashboard/inventory"
          className="inline-flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
        >
          <ArrowRight size={16} />
          بازگشت به انبار
        </Link>

        {!current ? (
          <Card>
            <p className="text-center text-stone-500 dark:text-stone-400">
              {pending ? "در حال دریافت..." : "آیتمی پیدا نشد"}
            </p>
          </Card>
        ) : (
          <>
            {/* Header */}
            <Card>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {pageTitle}
                    <Badge tone={stockLabelTone}>{stockLabel}</Badge>
                  </div>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    واحد {baseUnitLabel(current.item.baseUnit)} • دسته{" "}
                    {UNIT_TYPE_LABELS[current.item.unitType] ??
                      current.item.unitType}{" "}
                    • حداقل موجودی{" "}
                    {formatBaseQuantity(
                      current.item.minStock,
                      current.item.baseUnit,
                    )}
                    {current.item.description && (
                      <> • {current.item.description}</>
                    )}
                  </p>
                  <p className="mt-3 text-2xl font-bold text-stone-900 dark:text-stone-100">
                    {formatBaseQuantity(
                      current.item.currentStock,
                      current.item.baseUnit,
                    )}
                    <span className="text-sm font-normal text-stone-500 dark:text-stone-400 me-2">
                      موجودی فعلی
                    </span>
                  </p>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    ارزش موجودی: {formatPrice(current.valuation.totalValue)}
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2"
                      onClick={() => setModal("in")}
                    >
                      <Plus size={16} />
                      ورود کالا
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-2"
                      onClick={() => setModal("out")}
                    >
                      <Minus size={16} />
                      خروج کالا
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-2"
                      onClick={() => setModal("adjust")}
                    >
                      <SlidersHorizontal size={16} />
                      اصلاح
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-2"
                      onClick={() => setModal("edit")}
                    >
                      <Pencil size={16} />
                      ویرایش
                    </Button>
                  </div>
                )}
              </div>
            </Card>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2">
              {(["batches", "ledger"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`px-4 py-2 text-sm rounded-xl transition motion-reduce:transition-none cursor-pointer ${
                    tab === t
                      ? "bg-ember-500 text-white"
                      : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500"
                  }`}
                >
                  {t === "batches" ? "بچ‌ها (به ترتیب ورود)" : "گردش کالا"}
                </button>
              ))}
            </div>

            {tab === "batches" ? (
              <Card>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                      <tr>
                        <th className="px-4 py-3">بچ</th>
                        <th className="px-4 py-3 text-center">باقی‌مانده</th>
                        <th className="px-4 py-3 text-center">قیمت واحد</th>
                        <th className="px-4 py-3 text-center">ورود</th>
                        <th className="px-4 py-3 text-center">انقضا</th>
                        <th className="px-4 py-3 text-center">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {current.batches.map((b, idx) => (
                        <tr
                          key={b._id}
                          className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                        >
                          <td className="px-4 py-3">
                            <span className="block font-medium text-stone-900 dark:text-stone-100">
                              {b.batchNumber || `بچ ${formatNumber(idx + 1)}`}
                            </span>
                            <span className="block text-xs text-stone-500 dark:text-stone-400">
                              اولیه:{" "}
                              {formatBaseQuantity(
                                b.initialQty,
                                current.item.baseUnit,
                              )}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            {formatBaseQuantity(
                              b.remainingQty,
                              current.item.baseUnit,
                            )}
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            <UnitCost
                              perBase={b.unitCost}
                              baseUnit={current.item.baseUnit}
                            />
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            {formatFaDateTime(b.receivedAt, {
                              monthName: true,
                              dateOnly: true,
                            })}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {b.expiryDate ? (
                              <ExpiryCell expiryDate={b.expiryDate} />
                            ) : (
                              <span className="text-stone-500 dark:text-stone-400">
                                —
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <BatchStatus batch={b} isNext={idx === 0} />
                          </td>
                        </tr>
                      ))}
                      {current.batches.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="text-center py-6 text-stone-500 dark:text-stone-400"
                          >
                            هنوز بچی ثبت نشده — با «ورود کالا» شروع کنید
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2">
                  {current.batches.map((b, idx) => (
                    <BatchCard
                      key={b._id}
                      batch={b}
                      baseUnit={current.item.baseUnit}
                      index={idx}
                    />
                  ))}
                  {current.batches.length === 0 && (
                    <p className="p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                      هنوز بچی ثبت نشده — با «ورود کالا» شروع کنید
                    </p>
                  )}
                </div>
              </Card>
            ) : (
              <Card>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                      <tr>
                        <th className="px-4 py-3">نوع</th>
                        <th className="px-4 py-3 text-center">مقدار</th>
                        <th className="px-4 py-3 text-center">قیمت واحد</th>
                        <th className="px-4 py-3 text-center">جمع</th>
                        <th className="px-4 py-3 text-center">موجودی بعد</th>
                        <th className="px-4 py-3 text-center">زمان</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transactions.map((t) => (
                        <tr
                          key={t._id}
                          className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                        >
                          <td className="px-4 py-3">
                            <TransactionType t={t} />
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            {signedQty(t, current.item.baseUnit)}
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            <UnitCost
                              perBase={t.unitCost}
                              baseUnit={current.item.baseUnit}
                            />
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            {formatPrice(t.totalCost)}
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                            {formatBaseQuantity(
                              t.balanceAfter,
                              current.item.baseUnit,
                            )}
                          </td>
                          <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                            {formatFaDateTime(t.createdAt, { monthName: true })}
                          </td>
                        </tr>
                      ))}
                      {transactions.length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="text-center py-6 text-stone-500 dark:text-stone-400"
                          >
                            {pending ? "در حال دریافت..." : "تراکنشی ثبت نشده است"}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2">
                  {transactions.map((t) => (
                    <TransactionCard
                      key={t._id}
                      t={t}
                      baseUnit={current.item.baseUnit}
                    />
                  ))}
                  {transactions.length === 0 && (
                    <p className="p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                      {pending ? "در حال دریافت..." : "تراکنشی ثبت نشده است"}
                    </p>
                  )}
                </div>

                <Pagination
                  currentPage={ledgerPage}
                  totalPages={ledgerTotalPages}
                  onPageChange={setLedgerPage}
                />
              </Card>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** Badge for one batch in the desktop table. */
function BatchStatus({
  batch,
  isNext,
}: {
  batch: StockBatchType;
  isNext: boolean;
}) {
  if (batch.isDepleted || batch.remainingQty <= 0) {
    return <Badge tone="neutral">تمام‌شده</Badge>;
  }
  if (isNext) return <Badge tone="info">نوبت بعدی مصرف</Badge>;
  return <Badge tone="success">موجود</Badge>;
}

/** One batch as a phone card: number, remaining, cost, dates. */
function BatchCard({
  batch,
  baseUnit,
  index,
}: {
  batch: StockBatchType;
  baseUnit: string;
  index: number;
}) {
  return (
    <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-medium text-stone-900 dark:text-stone-100">
          {batch.batchNumber || `بچ ${formatNumber(index + 1)}`}
        </span>
        <BatchStatus batch={batch} isNext={index === 0} />
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">باقی‌مانده</span>
        <span>
          {formatBaseQuantity(batch.remainingQty, baseUnit)} از{" "}
          {formatBaseQuantity(batch.initialQty, baseUnit)}
        </span>
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">قیمت واحد</span>
        <UnitCost perBase={batch.unitCost} baseUnit={baseUnit} />
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">ورود</span>
        <span>{formatFaDateTime(batch.receivedAt, { monthName: true, dateOnly: true })}</span>
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">انقضا</span>
        {batch.expiryDate ? (
          <ExpiryCell expiryDate={batch.expiryDate} />
        ) : (
          <span>—</span>
        )}
      </div>
    </div>
  );
}

/** A signed base quantity: `+` in, `−` out. */
function signedQty(t: InventoryTransactionType, baseUnit: string): string {
  return `${t.direction === "IN" ? "+" : "−"}${formatBaseQuantity(
    t.qtyBase,
    baseUnit,
  )}`;
}

/** Type badge plus the optional reason/note under it. */
function TransactionType({ t }: { t: InventoryTransactionType }) {
  return (
    <div className="min-w-0">
      <Badge tone={t.direction === "IN" ? "success" : "danger"}>
        {transactionTypeLabel(t.type)}
      </Badge>
      {t.notes && (
        <span className="mt-1 block break-words text-xs text-stone-500 dark:text-stone-400">
          {t.notes}
        </span>
      )}
    </div>
  );
}

/** One movement as a phone card: type, qty, balance, cost, time. */
function TransactionCard({
  t,
  baseUnit,
}: {
  t: InventoryTransactionType;
  baseUnit: string;
}) {
  return (
    <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <TransactionType t={t} />
        </div>
        <span
          className={`shrink-0 font-bold ${
            t.direction === "IN"
              ? "text-green-600 dark:text-green-400"
              : "text-red-600 dark:text-red-400"
          }`}
        >
          {signedQty(t, baseUnit)}
        </span>
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">موجودی بعد</span>
        <span>{formatBaseQuantity(t.balanceAfter, baseUnit)}</span>
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">قیمت واحد</span>
        <UnitCost perBase={t.unitCost} baseUnit={baseUnit} />
      </div>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        {formatFaDateTime(t.createdAt, { monthName: true })}
      </p>
    </div>
  );
}
