"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  Minus,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteInventoryItem,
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
import { notifyError, notifySuccess } from "@/libs/toast";
import Modal from "@/components/Modal";
import ConfirmDialog from "@/components/ConfirmDialog";
import { PermissionDeniedState } from "@/components/ErrorState";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import Pagination from "@/components/dashboard/Pagination";
import { StockInForm } from "@/features/inventory/forms/StockInForm";
import { ConsumeForm } from "@/features/inventory/forms/ConsumeForm";
import { AdjustForm } from "@/features/inventory/forms/AdjustForm";
import { UpdateInventoryItemForm } from "@/features/inventory/forms/UpdateInventoryItemForm";
import { ProposalForm } from "@/features/inventory/forms/ProposalForm";
import {
  transactionTypeLabel,
  unitShortLabel,
} from "@/features/inventory/schemas";
import {
  baseUnitLabel,
  daysUntilExpiry,
  expiryTone,
  formatBaseQuantity,
  nextBatchId,
  stockHealthBadge,
  unitCostForDisplay,
} from "@/features/inventory/stock";
import {
  canUseCapability,
  isOwnerRole,
} from "@/features/employee/capabilities";
import type { ProposalKindValue } from "@/features/stock-proposal/schemas";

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

type FormSuccessSummary = {
  kind: "in" | "out" | "adjust" | "update" | "proposal";
  qty?: number;
  unit?: string;
};

type PageNotice =
  | { kind: "success" | "refetch" | "proposal"; text: string }
  | null;

const TAB_ORDER = ["batches", "ledger"] as const;
type TabId = (typeof TAB_ORDER)[number];
const TAB_LABELS: Record<TabId, string> = {
  batches: "سری‌های ورود",
  ledger: "گردش کالا",
};

const PROPOSAL_KIND_FOR_MODAL: Partial<Record<Exclude<ModalKind, null>, ProposalKindValue>> = {
  in: "STOCK_IN",
  out: "CONSUME",
  adjust: "ADJUSTMENT",
};

function successNoticeText(summary: FormSuccessSummary): string {
  const label =
    summary.kind === "in"
      ? "ورود"
      : summary.kind === "out"
        ? "خروج"
        : summary.kind === "adjust"
          ? "اصلاح موجودی"
          : "ویرایش کالا";
  if (summary.qty !== undefined && summary.unit) {
    return `${label} ${formatNumber(summary.qty)} ${unitShortLabel(summary.unit)} ثبت شد`;
  }
  return `${label} ثبت شد`;
}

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
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const backHref = `/dashboard/inventory?focus=${id}`;

  const dispatch = useAppDispatch();
  const { current, pending, transactions, transactionsTotal } =
    useAppSelector((state) => state.inventory);
  const planSnapshot = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const owner = isOwnerRole(user?.role);
  const canPropose = !owner && canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    planSnapshot === null ||
    isFeatureAllowed(planSnapshot.plan.limits, "inventory");
  const [modal, setModal] = useState<ModalKind>(null);
  const [tab, setTab] = useState<TabId>("batches");
  const [ledgerPage, setLedgerPage] = useState(1);
  const [opsOpen, setOpsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<PageNotice>(null);
  const [loadErrorKind, setLoadErrorKind] = useState<
    "not-found" | "forbidden" | null
  >(null);
  const [createdDismissed, setCreatedDismissed] = useState(false);
  const opsRef = useRef<HTMLDivElement>(null);
  const opsButtonRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const load = useCallback(() => {
    if (!id) return;
    dispatch(getInventoryItem(id))
      .unwrap()
      .then(() => setLoadErrorKind(null))
      .catch((err) => {
        const status =
          typeof err === "object" && err !== null && "statusCode" in err
            ? (err as { statusCode: unknown }).statusCode
            : undefined;
        if (status === 404) {
          setLoadErrorKind("not-found");
        } else if (status === 403) {
          setLoadErrorKind("forbidden");
        } else {
          notifyError(err);
          router.push("/dashboard/inventory");
        }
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

  // Deep links from the list page (`#batch-<id>`) land on a specific series:
  // scroll the visible row/card into view once (not after every refresh).
  const hashScrolledRef = useRef(false);
  useEffect(() => {
    if (!current || hashScrolledRef.current) return;
    const hash = window.location.hash;
    if (!hash.startsWith("#batch-")) return;
    const targetId = hash.slice(1);
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>(`[id="${targetId}"]`),
    );
    const visible =
      candidates.find((element) => element.offsetParent !== null) ??
      candidates[0];
    if (!visible) return;
    hashScrolledRef.current = true;
    visible.scrollIntoView({ block: "center" });
    visible.focus({ preventScroll: true });
  }, [current]);

  // The «عملیات دیگر» menu closes on an outside click; Escape also returns
  // focus to its trigger.
  useEffect(() => {
    if (!opsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (opsRef.current && !opsRef.current.contains(event.target as Node)) {
        setOpsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpsOpen(false);
        opsButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [opsOpen]);

  const refreshItemAndLedger = useCallback(() => {
    if (!id) return;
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
  }, [dispatch, id, tab, ledgerPage]);

  const closeModal = useCallback(() => {
    setModal(null);
    // A recorded movement changes stock; refresh the item so the header
    // balance and batches never lag behind.
    refreshItemAndLedger();
  }, [refreshItemAndLedger]);

  const handleFormSuccess = useCallback(
    (summary: FormSuccessSummary) => {
      setModal(null);
      if (summary.kind === "proposal") {
        setNotice({
          kind: "proposal",
          text: "درخواست ارسال شد و هنوز موجودی تغییر نکرده است.",
        });
      } else {
        setNotice({ kind: "success", text: successNoticeText(summary) });
      }
      refreshItemAndLedger();
    },
    [refreshItemAndLedger],
  );

  const handleRefetchFailed = useCallback(() => {
    setModal(null);
    setNotice({
      kind: "refetch",
      text: "ثبت انجام شد؛ نمایش موجودی به‌روز نشد.",
    });
  }, []);

  const handleCheckLedger = useCallback(() => {
    setModal(null);
    setTab("ledger");
  }, []);

  const refreshNotice = useCallback(() => {
    if (!id) return;
    dispatch(getInventoryItem(id))
      .unwrap()
      .then(() => setNotice(null))
      .catch((err) => notifyError(err));
  }, [dispatch, id]);

  const runDelete = async () => {
    if (!id) return;
    try {
      const res = await dispatch(deleteInventoryItem(id)).unwrap();
      notifySuccess(res.message, "کالا حذف شد");
      setConfirmDelete(false);
      router.push("/dashboard/inventory");
    } catch (err) {
      notifyError(err);
    }
  };

  const dismissCreated = () => {
    setCreatedDismissed(true);
    router.replace(pathname ?? `/dashboard/inventory/${id}`);
  };

  const onTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null;
    // RTL: ArrowLeft moves to the next tab, ArrowRight back to the previous.
    if (event.key === "ArrowLeft") {
      nextIndex = (index + 1) % TAB_ORDER.length;
    } else if (event.key === "ArrowRight") {
      nextIndex = (index - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TAB_ORDER.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    setTab(TAB_ORDER[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  const modalTitle = owner
    ? modal === "in"
      ? "ثبت ورود کالا"
      : modal === "out"
        ? "ثبت خروج کالا"
        : modal === "edit"
          ? "ویرایش مشخصات کالا"
          : "اصلاح موجودی"
    : modal === "in"
      ? "درخواست ثبت ورود"
      : modal === "out"
        ? "درخواست ثبت خروج"
        : "درخواست اصلاح موجودی";

  const createdFlag =
    searchParams.get("created") === "1" && owner && !createdDismissed;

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

  const healthBadge = current
    ? stockHealthBadge(current.item)
    : null;
  const nextId = current ? nextBatchId(current.batches) : null;
  const ledgerTotalPages = Math.max(
    1,
    Math.ceil(transactionsTotal / LEDGER_PAGE_SIZE),
  );

  const batchesEmptyText = owner
    ? "هنوز سری ورودی ثبت نشده است. با «ثبت ورود» شروع کنید."
    : "هنوز سری ورودی ثبت نشده است.";

  return (
    <>
      <Modal
        isOpen={(owner || canPropose) && modal !== null}
        onClose={closeModal}
        title={modalTitle}
        maxWidth="max-w-md"
        mobileSheet
      >
        {modal === "in" && current && owner && (
          <StockInForm
            item={current.item}
            onClose={closeModal}
            onSuccess={handleFormSuccess}
            onRefetchFailed={handleRefetchFailed}
            onCheckLedger={handleCheckLedger}
          />
        )}
        {modal === "out" && current && owner && (
          <ConsumeForm
            item={current.item}
            onClose={closeModal}
            onSuccess={handleFormSuccess}
            onRefetchFailed={handleRefetchFailed}
            onCheckLedger={handleCheckLedger}
          />
        )}
        {modal === "adjust" && current && owner && (
          <AdjustForm
            item={current.item}
            onClose={closeModal}
            onSuccess={handleFormSuccess}
            onRefetchFailed={handleRefetchFailed}
            onCheckLedger={handleCheckLedger}
          />
        )}
        {modal === "edit" && current && owner && (
          <UpdateInventoryItemForm
            item={current.item}
            onClose={closeModal}
            onSuccess={handleFormSuccess}
            onRefetchFailed={handleRefetchFailed}
          />
        )}
        {modal !== null && modal !== "edit" && current && canPropose && (
          <ProposalForm
            item={current.item}
            kind={PROPOSAL_KIND_FOR_MODAL[modal] ?? "STOCK_IN"}
            onClose={closeModal}
            onSuccess={handleFormSuccess}
          />
        )}
      </Modal>

      <ConfirmDialog
        isOpen={owner && confirmDelete}
        title="حذف کالا"
        description={
          current ? (
            <>
              <span className="font-medium text-stone-900 dark:text-stone-100">
                {current.item.name}
              </span>{" "}
              — این کالا از انبار حذف می‌شود و تاریخچه گردش آن حفظ می‌ماند.
              بازگردانی در دسترس نیست.
            </>
          ) : (
            "این کالا از انبار حذف می‌شود و تاریخچه گردش آن حفظ می‌ماند. بازگردانی در دسترس نیست."
          )
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={runDelete}
        onCancel={() => setConfirmDelete(false)}
      />

      <div className="space-y-6">
        <Link
          href={backHref}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
        >
          <ArrowRight size={16} />
          بازگشت به کالاها
        </Link>

        {createdFlag && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-green-500/30 bg-green-500/10 px-3 py-2 text-sm text-green-800 dark:text-green-300"
          >
            <span className="min-w-0">
              کالا ایجاد شد. برای ثبت موجودی، ورود کالا را انتخاب کنید.
            </span>
            <button
              type="button"
              onClick={dismissCreated}
              aria-label="بستن"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-green-500/10 transition motion-reduce:transition-none cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${
              notice.kind === "success"
                ? "border-green-500/30 bg-green-500/10 text-green-800 dark:text-green-300"
                : notice.kind === "refetch"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  : "border-ember-500/30 bg-ember-50 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100"
            }`}
          >
            <span className="min-w-0">{notice.text}</span>
            <span className="flex shrink-0 flex-wrap items-center gap-2">
              {notice.kind === "refetch" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={refreshNotice}
                >
                  تازه‌سازی
                </Button>
              )}
              {notice.kind === "proposal" && (
                <Link
                  href="/dashboard/stock-proposals"
                  className="inline-flex min-h-11 items-center rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 px-4 text-sm font-medium text-stone-800 dark:text-stone-100 hover:border-ember-500 transition motion-reduce:transition-none"
                >
                  مشاهده پیشنهادها
                </Link>
              )}
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="بستن"
                className="grid h-9 w-9 place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
              >
                <X size={16} />
              </button>
            </span>
          </div>
        )}

        {loadErrorKind === "not-found" ? (
          <Card>
            <div className="space-y-4 text-center">
              <p className="text-stone-600 dark:text-stone-300">
                کالا در دسترس نیست.
              </p>
              <Link
                href={backHref}
                className="inline-flex min-h-11 items-center rounded-xl bg-ember-500 px-4 text-sm font-medium text-white hover:bg-ember-600 transition motion-reduce:transition-none"
              >
                بازگشت به کالاها
              </Link>
            </div>
          </Card>
        ) : loadErrorKind === "forbidden" ? (
          <Card>
            <PermissionDeniedState message="به این عملیات دسترسی ندارید." />
          </Card>
        ) : !current ? (
          <Card>
            <p className="text-center text-stone-500 dark:text-stone-400">
              {pending ? "در حال دریافت..." : "کالایی پیدا نشد"}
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
                    {healthBadge && (
                      <Badge tone={healthBadge.tone}>
                        {healthBadge.label}
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    واحد {baseUnitLabel(current.item.baseUnit)} • دسته{" "}
                    {UNIT_TYPE_LABELS[current.item.unitType] ??
                      current.item.unitType}
                    {current.item.description && (
                      <> • {current.item.description}</>
                    )}
                  </p>
                  <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
                    موجودی فعلی
                  </p>
                  <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
                    {formatBaseQuantity(
                      current.item.currentStock,
                      current.item.baseUnit,
                    )}
                  </p>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    حد هشدار موجودی:{" "}
                    {formatBaseQuantity(
                      current.item.minStock,
                      current.item.baseUnit,
                    )}
                  </p>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    ارزش موجودی: {formatPrice(current.valuation.totalValue)}
                  </p>
                </div>
                {(owner || canPropose) && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2 min-h-11"
                      onClick={() => setModal("in")}
                    >
                      <Plus size={16} />
                      {owner ? "ثبت ورود" : "درخواست ثبت ورود"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-2 min-h-11"
                      onClick={() => setModal("out")}
                    >
                      <Minus size={16} />
                      {owner ? "ثبت خروج" : "درخواست ثبت خروج"}
                    </Button>
                    <div className="relative" ref={opsRef}>
                      <button
                        ref={opsButtonRef}
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={opsOpen}
                        onClick={() => setOpsOpen((open) => !open)}
                        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 px-4 py-1.5 text-sm font-medium text-stone-800 dark:text-stone-100 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
                      >
                        عملیات دیگر
                        <ChevronDown
                          size={16}
                          className={
                            opsOpen ? "rotate-180 transition motion-reduce:transition-none" : "transition motion-reduce:transition-none"
                          }
                        />
                      </button>
                      {opsOpen && (
                        <div
                          role="menu"
                          aria-label="عملیات دیگر"
                          className="absolute end-0 top-full z-30 mt-2 min-w-48 space-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-1.5 shadow-lg"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpsOpen(false);
                              setModal("adjust");
                            }}
                            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
                          >
                            <SlidersHorizontal size={16} />
                            {owner
                              ? "اصلاح موجودی"
                              : "درخواست اصلاح موجودی"}
                          </button>
                          {owner && (
                            <>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpsOpen(false);
                                  setModal("edit");
                                }}
                                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
                              >
                                <Pencil size={16} />
                                ویرایش مشخصات
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpsOpen(false);
                                  setConfirmDelete(true);
                                }}
                                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                              >
                                <Trash2 size={16} />
                                حذف کالا
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </Card>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="بخش‌های کالا">
              {TAB_ORDER.map((t, index) => (
                <button
                  key={t}
                  ref={(element) => {
                    tabRefs.current[index] = element;
                  }}
                  type="button"
                  role="tab"
                  id={`inventory-tab-${t}`}
                  aria-selected={tab === t}
                  aria-controls={`inventory-panel-${t}`}
                  onClick={() => setTab(t)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
                  className={`min-h-11 px-4 py-2 text-sm rounded-xl transition motion-reduce:transition-none cursor-pointer ${
                    tab === t
                      ? "bg-ember-500 text-white"
                      : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500"
                  }`}
                >
                  {TAB_LABELS[t]}
                </button>
              ))}
            </div>

            {tab === "batches" ? (
              <div
                role="tabpanel"
                id="inventory-panel-batches"
                aria-labelledby="inventory-tab-batches"
              >
                <Card>
                  <p className="mb-4 text-sm text-stone-500 dark:text-stone-400">
                    هر سری، مقدار واردشده در یک نوبت است. مصرف طبق ترتیب ورود
                    انجام می‌شود.
                  </p>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm text-right">
                      <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                        <tr>
                          <th className="px-4 py-3">سری</th>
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
                            id={`batch-${b._id}`}
                            tabIndex={-1}
                            className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                          >
                            <td className="px-4 py-3">
                              <span className="block font-medium text-stone-900 dark:text-stone-100">
                                {b.batchNumber ||
                                  `سری ${formatNumber(idx + 1)}`}
                              </span>
                              <span className="block text-xs text-stone-500 dark:text-stone-400">
                                مانده از مقدار اولیه:{" "}
                                {formatBaseQuantity(
                                  b.remainingQty,
                                  current.item.baseUnit,
                                )}{" "}
                                از{" "}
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
                                  تاریخ انقضا ثبت نشده
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <BatchStatus
                                batch={b}
                                isNext={b._id === nextId}
                              />
                            </td>
                          </tr>
                        ))}
                        {current.batches.length === 0 && (
                          <tr>
                            <td
                              colSpan={6}
                              className="text-center py-6 text-stone-500 dark:text-stone-400"
                            >
                              {batchesEmptyText}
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
                        isNext={b._id === nextId}
                      />
                    ))}
                    {current.batches.length === 0 && (
                      <p className="p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                        {batchesEmptyText}
                      </p>
                    )}
                  </div>
                </Card>
              </div>
            ) : (
              <div
                role="tabpanel"
                id="inventory-panel-ledger"
                aria-labelledby="inventory-tab-ledger"
              >
                <Card>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm text-right">
                      <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                        <tr>
                          <th className="px-4 py-3">نوع</th>
                          <th className="px-4 py-3 text-center">مقدار</th>
                          <th className="px-4 py-3 text-center">قیمت واحد</th>
                          <th className="px-4 py-3 text-center">جمع</th>
                          <th className="px-4 py-3 text-center">
                            موجودی پس از ثبت
                          </th>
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
                              {formatFaDateTime(t.createdAt, {
                                monthName: true,
                              })}
                            </td>
                          </tr>
                        ))}
                        {transactions.length === 0 && (
                          <tr>
                            <td
                              colSpan={6}
                              className="text-center py-6 text-stone-500 dark:text-stone-400"
                            >
                              {pending
                                ? "در حال دریافت..."
                                : "تراکنشی ثبت نشده است"}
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
                        {pending
                          ? "در حال دریافت..."
                          : "تراکنشی ثبت نشده است"}
                      </p>
                    )}
                  </div>

                  <Pagination
                    currentPage={ledgerPage}
                    totalPages={ledgerTotalPages}
                    onPageChange={setLedgerPage}
                  />
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** Badge for one batch: next for FIFO, depleted, or still in stock. */
function BatchStatus({
  batch,
  isNext,
}: {
  batch: StockBatchType;
  isNext: boolean;
}) {
  if (isNext) return <Badge tone="info">نوبت بعدی مصرف</Badge>;
  if (batch.isDepleted || batch.remainingQty <= 0) {
    return <Badge tone="neutral">تمام‌شده</Badge>;
  }
  return <Badge tone="success">موجود</Badge>;
}

/** One batch as a phone card: number, remaining, cost, dates. */
function BatchCard({
  batch,
  baseUnit,
  index,
  isNext,
}: {
  batch: StockBatchType;
  baseUnit: string;
  index: number;
  isNext: boolean;
}) {
  return (
    <div
      id={`batch-${batch._id}`}
      tabIndex={-1}
      className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-medium text-stone-900 dark:text-stone-100">
          {batch.batchNumber || `سری ${formatNumber(index + 1)}`}
        </span>
        <BatchStatus batch={batch} isNext={isNext} />
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-300">
        مانده از مقدار اولیه:{" "}
        {formatBaseQuantity(batch.remainingQty, baseUnit)} از{" "}
        {formatBaseQuantity(batch.initialQty, baseUnit)}
      </p>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">قیمت واحد</span>
        <UnitCost perBase={batch.unitCost} baseUnit={baseUnit} />
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">ورود</span>
        <span>
          {formatFaDateTime(batch.receivedAt, {
            monthName: true,
            dateOnly: true,
          })}
        </span>
      </div>
      <div className="flex items-center justify-between text-sm text-stone-600 dark:text-stone-300">
        <span className="text-stone-500 dark:text-stone-400">انقضا</span>
        {batch.expiryDate ? (
          <ExpiryCell expiryDate={batch.expiryDate} />
        ) : (
          <span>تاریخ انقضا ثبت نشده</span>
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
        <span className="text-stone-500 dark:text-stone-400">
          موجودی پس از ثبت
        </span>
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
