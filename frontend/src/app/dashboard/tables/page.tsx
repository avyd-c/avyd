"use client";

import { useCallback, useEffect, useState } from "react";
import { Armchair, Edit, Layers, Plus, Trash2, Users } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteFloorSection,
  deleteTable,
  getFloorSections,
  getTables,
} from "@/store/tables/action";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { classifyLoad, loadErrorMessage } from "@/features/dashboard/load-state";
import {
  groupTablesByFloorSection,
  occupancyDetail,
  occupancyOf,
  OCCUPANCY_LABEL,
  OCCUPANCY_TONE,
  UNGROUPED_SECTION_ID,
} from "@/features/tables/occupancy";
import { TableForm } from "@/features/tables/forms/TableForm";
import { FloorSectionForm } from "@/features/tables/forms/FloorSectionForm";
import type { FloorSectionType, TableType } from "@/features/tables/types";
import { canUseCapability } from "@/features/employee/capabilities";

/** The backend caps a page at 100; the map wants the whole floor in one read. */
const PAGE_SIZE = 100;

interface TableCardProps {
  table: TableType;
  canWrite: boolean;
  onEdit: (table: TableType) => void;
  onDelete: (table: TableType) => void;
}

/** One table on the map: label, capacity and occupancy as text + colour. */
function TableCard({ table, canWrite, onEdit, onDelete }: TableCardProps) {
  const occupancy = occupancyOf(table);
  return (
    <div className="min-w-0 flex flex-col gap-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-stone-900 dark:text-stone-100">
            {table.label}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
            <Users size={14} aria-hidden="true" />
            ظرفیت {formatNumber(table.capacity)} نفر
          </p>
        </div>
        <Badge tone={OCCUPANCY_TONE[occupancy]}>
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-current"
          />
          {OCCUPANCY_LABEL[occupancy]}
        </Badge>
      </div>

      <p className="text-xs text-stone-500 dark:text-stone-400">
        {occupancyDetail(table)}
      </p>

      <div className="flex items-center justify-between gap-2">
        {table.isActive ? (
          <span className="text-xs text-green-600 dark:text-green-400">
            فعال
          </span>
        ) : (
          <Badge>غیرفعال</Badge>
        )}
        {canWrite && (
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => onEdit(table)}
              className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
              aria-label={`ویرایش میز ${table.label}`}
              title="ویرایش"
            >
              <Edit size={18} />
            </button>
            <button
              type="button"
              onClick={() => onDelete(table)}
              className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
              aria-label={`حذف میز ${table.label}`}
              title="حذف"
            >
              <Trash2 size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The dining-room map (#279, backend #277): floor sections as groups, one card
 * per table with its occupancy as a text label plus colour. Drag-free by
 * design, so it holds at 300px and needs no pointer gestures.
 */
export default function TablesPage() {
  const dispatch = useAppDispatch();
  const { tables, tablesTotal, floorSections, pending, error, lastError } =
    useAppSelector((state) => state.tables);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "tables:write");

  const [page, setPage] = useState(1);
  const [tableModal, setTableModal] = useState<{
    table: TableType | null;
    floorSectionId?: string;
  } | null>(null);
  const [sectionModal, setSectionModal] = useState<{
    section: FloorSectionType | null;
  } | null>(null);
  const [deleteTableTarget, setDeleteTableTarget] = useState<TableType | null>(
    null
  );
  const [deleteSectionTarget, setDeleteSectionTarget] =
    useState<FloorSectionType | null>(null);

  const load = useCallback(() => {
    dispatch(getTables({ page, limit: PAGE_SIZE }));
    dispatch(getFloorSections({ page: 1, limit: PAGE_SIZE }));
  }, [dispatch, page]);

  useEffect(() => {
    load();
  }, [load]);

  const groups = groupTablesByFloorSection(tables, floorSections);
  const totalPages = Math.max(1, Math.ceil(tablesTotal / PAGE_SIZE));
  const listState = classifyLoad({
    pending,
    error,
    count: tables.length + floorSections.length,
  });

  const closeModals = () => {
    setTableModal(null);
    setSectionModal(null);
    load();
  };

  const confirmDeleteTable = () => {
    if (!deleteTableTarget) return;
    dispatch(deleteTable(deleteTableTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "میز حذف شد");
        load();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteTableTarget(null));
  };

  const confirmDeleteSection = () => {
    if (!deleteSectionTarget) return;
    dispatch(deleteFloorSection(deleteSectionTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "بخش سالن حذف شد");
        load();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteSectionTarget(null));
  };

  return (
    <>
      <ConfirmDialog
        isOpen={deleteTableTarget !== null}
        title="حذف میز"
        description={
          deleteTableTarget
            ? `میز «${deleteTableTarget.label}» حذف می‌شود. میزی که سفارش باز دارد حذف نمی‌شود. ادامه می‌دهید؟`
            : undefined
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDeleteTable}
        onCancel={() => setDeleteTableTarget(null)}
      />

      <ConfirmDialog
        isOpen={deleteSectionTarget !== null}
        title="حذف بخش سالن"
        description={
          deleteSectionTarget
            ? `بخش «${deleteSectionTarget.name}» حذف می‌شود. میزهای این بخش حذف نمی‌شوند و به «بدون بخش» می‌روند. ادامه می‌دهید؟`
            : undefined
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDeleteSection}
        onCancel={() => setDeleteSectionTarget(null)}
      />

      <Modal
        isOpen={tableModal !== null}
        onClose={() => setTableModal(null)}
        title={tableModal?.table ? "ویرایش میز" : "میز جدید"}
        maxWidth="max-w-lg"
        mobileSheet
      >
        <TableForm
          table={tableModal?.table}
          defaultFloorSectionId={tableModal?.floorSectionId}
          floorSections={floorSections}
          onClose={closeModals}
        />
      </Modal>

      <Modal
        isOpen={sectionModal !== null}
        onClose={() => setSectionModal(null)}
        title={sectionModal?.section ? "ویرایش بخش سالن" : "بخش سالن جدید"}
        maxWidth="max-w-md"
        mobileSheet
      >
        <FloorSectionForm
          section={sectionModal?.section}
          onClose={closeModals}
        />
      </Modal>

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <Armchair size={20} className="text-ember-600 dark:text-ember-200" />
              میزها و سالن
            </h1>
            {canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  onClick={() => setSectionModal({ section: null })}
                >
                  <Layers size={18} />
                  بخش سالن
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="gap-2"
                  onClick={() => setTableModal({ table: null })}
                >
                  <Plus size={18} />
                  میز جدید
                </Button>
              </div>
            )}
          </div>

          {listState === "stale" && (
            <div className="mt-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          {tables.length === 0 && floorSections.length === 0 && (
            <div className="py-10 text-center space-y-3">
              {listState === "loading" ? (
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  در حال دریافت...
                </p>
              ) : listState === "error" ? (
                <ErrorState
                  error={lastError}
                  message={loadErrorMessage(
                    error,
                    "دریافت میزها انجام نشد"
                  )}
                  onRetry={load}
                />
              ) : (
                <>
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    هنوز میزی ثبت نشده است. اول یک بخش سالن بسازید یا مستقیم میز
                    اضافه کنید.
                  </p>
                  {canWrite && (
                    <Button
                      type="button"
                      size="sm"
                      className="gap-2"
                      onClick={() => setTableModal({ table: null })}
                    >
                      <Plus size={18} />
                      افزودن اولین میز
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </Card>

        {groups.map((group) => (
          <Card key={group.id}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="min-w-0 text-lg font-semibold text-stone-900 dark:text-stone-100">
                <span className="truncate">{group.name}</span>
                <span className="ms-2 text-xs font-normal text-stone-500 dark:text-stone-400">
                  {formatNumber(group.tables.length)} میز
                </span>
              </h2>
              {canWrite && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setTableModal({
                        table: null,
                        floorSectionId:
                          group.id === UNGROUPED_SECTION_ID
                            ? undefined
                            : group.id,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs text-ember-700 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                    aria-label={`افزودن میز به ${group.name}`}
                  >
                    <Plus size={16} />
                    میز
                  </button>
                  {group.id !== UNGROUPED_SECTION_ID && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setSectionModal({
                            section:
                              floorSections.find(
                                (section) => section._id === group.id
                              ) ?? null,
                          })
                        }
                        className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                        aria-label={`ویرایش بخش ${group.name}`}
                        title="ویرایش بخش"
                      >
                        <Edit size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const section = floorSections.find(
                            (row) => row._id === group.id
                          );
                          if (section) setDeleteSectionTarget(section);
                        }}
                        className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                        aria-label={`حذف بخش ${group.name}`}
                        title="حذف بخش"
                      >
                        <Trash2 size={18} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {group.tables.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                میزی در این بخش نیست.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
                {group.tables.map((table) => (
                  <TableCard
                    key={table._id}
                    table={table}
                    canWrite={canWrite}
                    onEdit={(row) => setTableModal({ table: row })}
                    onDelete={(row) => setDeleteTableTarget(row)}
                  />
                ))}
              </div>
            )}
          </Card>
        ))}

        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      </div>
    </>
  );
}
