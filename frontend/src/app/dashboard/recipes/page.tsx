"use client";

import { useEffect, useMemo, useState } from "react";
import { ChefHat, History, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenu, getMenus } from "@/store/menu/action";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { clearMenu } from "@/store/menu/menuSlice";
import {
  consumeSale,
  deleteRecipe,
  getRecipe,
  getRecipeCost,
  getRecipeVersions,
} from "@/store/inventory/action";
import { clearRecipe } from "@/store/inventory/inventorySlice";
import { formatNumber, formatPrice } from "@/libs/price";
import { formatFaDateTime } from "@/features/order/constants";
import { notifySuccess, notifyError } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

type FlatItem = { id: string; name: string; categoryName: string; price: number };

export default function RecipesPage() {
  const dispatch = useAppDispatch();
  const menus = useAppSelector((state) => state.menu.menus ?? []);
  const menu = useAppSelector((state) => state.menu.menu);
  const {
    recipe,
    recipeCost,
    recipeVersions = [],
    pending,
    error,
    lastError,
  } = useAppSelector((state) => state.inventory);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const recipesAllowed =
    currentPlan === null ||
    isFeatureAllowed(currentPlan.plan.limits, "receipts");

  const router = useRouter();
  const [menuId, setMenuId] = useState("");
  const [itemId, setItemId] = useState("");
  const [saleQty, setSaleQty] = useState("1");
  const [confirmSale, setConfirmSale] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    dispatch(getMenus({ limit: 100 }));
    return () => {
      dispatch(clearMenu());
      dispatch(clearRecipe());
    };
  }, [dispatch]);

  useEffect(() => {
    if (menuId) {
      dispatch(getMenu(menuId));
      setItemId("");
      dispatch(clearRecipe());
    }
  }, [dispatch, menuId]);

  useEffect(() => {
    if (itemId) {
      dispatch(getRecipe(itemId));
      dispatch(getRecipeCost({ menuItemId: itemId }));
      dispatch(getRecipeVersions(itemId));
    }
  }, [dispatch, itemId]);

  const reloadRecipe = () => {
    if (!itemId) return;
    dispatch(getRecipe(itemId));
    dispatch(getRecipeCost({ menuItemId: itemId }));
    dispatch(getRecipeVersions(itemId));
  };

  // One decision for loading / empty / error / stale (#100): a failed fetch
  // must never render as "برای این آیتم رسپی ثبت نشده است."
  const recipeState = classifyLoad({
    pending,
    error,
    count: recipe ? 1 : 0,
  });
  const versionsState = classifyLoad({
    pending,
    error,
    count: recipeVersions.length,
  });
  const costState = classifyLoad({
    pending,
    error,
    count: recipeCost?.lines?.length ?? 0,
  });

  const flatItems: FlatItem[] = useMemo(() => {
    if (!menu) return [];
    return (menu.categories ?? []).flatMap((c) =>
      (c.items ?? []).map((i) => ({
        id: i.id,
        name: i.name,
        categoryName: c.name,
        price: i.price,
      }))
    );
  }, [menu]);

  const selectedItem = flatItems.find((i) => i.id === itemId);

  const doSale = () => {
    const quantity = Math.max(1, parseInt(saleQty) || 1);
    dispatch(consumeSale({ menuItemId: itemId, quantity }))
      .unwrap()
      .then((res) => {
        notifySuccess(
          res.message,
          `مصرف فروش ثبت شد — بهای تمام‌شده: ${formatPrice(res.data?.totalCost ?? 0)}`
        );
        dispatch(getRecipeCost({ menuItemId: itemId }));
      })
      .catch((err) => notifyError(err))
      .finally(() => setConfirmSale(false));
  };

  const doDelete = () => {
    dispatch(deleteRecipe(itemId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "رسپی حذف شد");
        dispatch(clearRecipe());
      })
      .catch((err) => notifyError(err))
      .finally(() => setConfirmDelete(false));
  };

  // The plan gate and the ready view are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2 mb-2">
      <ChefHat size={20} className="text-ember-600 dark:text-ember-200" />
      رسپی‌ها و بهای تمام‌شده
    </h1>
  );

  if (!recipesAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="رسپی‌ها در پلن فعلی شما فعال نیست"
          description="برای استفاده از رسپی‌ها، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <>
      <ConfirmDialog
        isOpen={confirmSale}
        title="ثبت مصرف فروش"
        description={`مواد اولیه ${saleQty} عدد «${selectedItem?.name}» به ترتیب ورود از انبار کم می‌شود. ادامه می‌دهید؟`}
        confirmText="بله، ثبت کن"
        cancelText="لغو"
        pending={pending}
        tone="default"
        onConfirm={doSale}
        onCancel={() => setConfirmSale(false)}
      />
      <ConfirmDialog
        isOpen={confirmDelete}
        title="حذف رسپی"
        description="رسپی غیرفعال می‌شود اما نسخه‌های قبلی و تاریخچه حفظ می‌ماند."
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(false)}
      />
      <div className="space-y-6">
        <Card>
          {pageTitle}
          <p className="text-sm text-stone-500 dark:text-stone-400 mb-4">
            رسپی هر آیتم را همان‌جا که آیتم را می‌سازید یا ویرایش می‌کنید تعریف
            کنید. این صفحه برای دیدن بهای تمام‌شده، تاریخچه نسخه‌ها و ثبت مصرف
            فروش است.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MenuSelect
              menus={menus}
              value={menuId}
              onChange={(v) => setMenuId(v)}
            />
            <ItemSelect items={flatItems} value={itemId} onChange={setItemId} />
          </div>
        </Card>

        {!itemId ? (
          <Card>
            <p className="text-center text-stone-500 dark:text-stone-400">
              ابتدا یک منو و سپس یک آیتم انتخاب کنید
            </p>
          </Card>
        ) : (
          <Card className="max-w-2xl">
            {/* Cost + actions */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2 className="font-bold text-stone-900 dark:text-stone-100 min-w-0 flex-1">
                  {selectedItem?.name}
                  <span className="block text-xs font-normal text-stone-500 dark:text-stone-400 mt-1">
                    {selectedItem && `قیمت فروش: ${formatPrice(selectedItem.price)}`}
                    {recipe &&
                      ` • نسخه ${formatNumber(recipe.recipe.currentVersion)}`}
                  </span>
                </h2>
                <div className="flex gap-2 flex-wrap shrink-0">
                  {menuId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => router.push(`/dashboard/menus/${menuId}`)}
                    >
                      ویرایش آیتم در منو
                    </Button>
                  )}
                  {recipe && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
                      aria-label="حذف رسپی"
                      title="حذف رسپی"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              </div>

              {recipeState === "loading" ? (
                <p className="text-center py-4 text-sm text-stone-500 dark:text-stone-400">
                  در حال دریافت...
                </p>
              ) : recipeState === "error" ? (
                <ErrorState
                  compact
                  error={lastError}
                  message={loadErrorMessage(error, "دریافت رسپی انجام نشد")}
                  onRetry={reloadRecipe}
                />
              ) : !recipe ? (
                <div className="text-center py-4 space-y-2">
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    برای این آیتم رسپی ثبت نشده است.
                  </p>
                  {menuId && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => router.push(`/dashboard/menus/${menuId}`)}
                    >
                      تعریف رسپی در فرم آیتم
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  {recipeState === "stale" && (
                    <StaleNotice onRetry={reloadRecipe} />
                  )}
                  <div className="rounded-xl bg-stone-50 dark:bg-white/5 p-4">
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                      بهای تمام‌شده
                    </p>
                    <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
                      {formatNumber(recipeCost?.totalCost)}
                      <span className="text-sm font-normal text-stone-500 dark:text-stone-400 mr-1">
                        تومان
                      </span>
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-right">
                      <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                        <tr>
                          <th className="px-4 py-3">ماده اولیه</th>
                          <th className="px-4 py-3 text-center">بهای تمام‌شده</th>
                          <th className="px-4 py-3 text-center">وضعیت</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(recipeCost?.lines ?? []).map((line) => (
                          <tr
                            key={line.inventoryItemId}
                            className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                          >
                            <td className="px-4 py-3">
                              <span className="block text-stone-800 dark:text-stone-100">
                                {line.name || "—"}
                              </span>
                              <span className="block text-xs text-stone-500 dark:text-stone-400">
                                نیاز: {formatNumber(line.qtyBase)} • موجودی:{" "}
                                {formatNumber(line.availableQty)}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                              {formatPrice(line.totalCost)}
                            </td>
                            <td className="px-4 py-3 text-center">
                              {line.feasible ? (
                                <Badge tone="success">موجودی کافی</Badge>
                              ) : (
                                <Badge tone="warning">موجودی ناکافی</Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                        {(recipeCost?.lines ?? []).length === 0 && (
                          <tr>
                            <td
                              colSpan={3}
                              className="text-center py-6 text-stone-500 dark:text-stone-400"
                            >
                              {costState === "loading" ? (
                                "در حال دریافت..."
                              ) : costState === "error" ? (
                                <ErrorState
                                  compact
                                  error={lastError}
                                  message={loadErrorMessage(
                                    error,
                                    "دریافت بهای تمام‌شده انجام نشد"
                                  )}
                                  onRetry={reloadRecipe}
                                />
                              ) : (
                                "ماده‌ای ثبت نشده است"
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  {/* Sale consume */}
                  <div className="flex items-end gap-2 pt-2">
                    <div className="w-28">
                      <SaleQtyInput value={saleQty} onChange={setSaleQty} />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setConfirmSale(true)}
                      disabled={pending}
                    >
                      ثبت مصرف فروش
                    </Button>
                  </div>
                </>
              )}
            </div>
          </Card>
        )}

        {itemId && recipe && (
          <Card className="max-w-2xl">
            <h2 className="font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2 mb-4">
              <History size={20} className="text-ember-600 dark:text-ember-200" />
              تاریخچه نسخه‌ها
            </h2>
            {versionsState === "loading" ? (
              <p className="text-sm text-stone-500 dark:text-stone-400 py-4 text-center">
                در حال دریافت...
              </p>
            ) : versionsState === "error" ? (
              <ErrorState
                compact
                error={lastError}
                message={loadErrorMessage(
                  error,
                  "دریافت تاریخچه نسخه‌ها انجام نشد"
                )}
                onRetry={reloadRecipe}
              />
            ) : versionsState === "empty" ? (
              <p className="text-sm text-stone-500 dark:text-stone-400 py-4 text-center">
                نسخه‌ای ثبت نشده است
              </p>
            ) : (
              <>
                {versionsState === "stale" && (
                  <div className="mb-2">
                    <StaleNotice onRetry={reloadRecipe} />
                  </div>
                )}
                <div className="space-y-2">
                {recipeVersions.map((v) => (
                  <div
                    key={v._id}
                    className="flex items-center justify-between gap-3 flex-wrap text-sm py-2 border-b border-stone-100 dark:border-white/5"
                  >
                    <span className="text-stone-800 dark:text-stone-100 min-w-0 flex-1">
                      نسخه {formatNumber(v.version)}
                      <span className="block text-xs text-stone-500 dark:text-stone-400">
                        {formatFaDateTime(v.createdAt)} •{" "}
                        {formatNumber(v.ingredients?.length ?? 0)} ماده
                        {(v.itemNamesSnapshot?.length ?? 0) > 0 &&
                          ` • ${v.itemNamesSnapshot.slice(0, 3).join("، ")}`}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatPrice(v.totalCostAtSave)}
                      </span>
                      <Badge tone="neutral">
                        {v.superseded ? "منسوخ" : "فعلی"}
                      </Badge>
                    </span>
                  </div>
                ))}
                </div>
              </>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

function MenuSelect({
  menus,
  value,
  onChange,
}: {
  menus: { id: string; name: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const form = useForm<MenuSelectValues>({
    resolver: zodResolver(menuSelectSchema),
    mode: "onChange",
    defaultValues: { menuId: value },
  });
  useEffect(() => {
    form.reset({ menuId: value });
  }, [value, form]);
  useEffect(() => {
    const sub = form.watch((vals) => {
      if (vals.menuId !== undefined && vals.menuId !== value) {
        onChange(vals.menuId ?? "");
      }
    });
    return () => sub.unsubscribe();
  }, [form, onChange, value]);
  return (
    <SelectInput
      control={form.control}
      name="menuId"
      label="منو"
      placeholder="انتخاب منو"
      options={menus.map((m) => ({ value: m.id, label: m.name }))}
    />
  );
}

// Wrapper to propagate select changes without a full form context.

function ItemSelect({
  items,
  value,
  onChange,
}: {
  items: FlatItem[];
  value: string;
  onChange: (v: string) => void;
}) {
  const form = useForm<ItemSelectValues>({
    resolver: zodResolver(itemSelectSchema),
    mode: "onChange",
    defaultValues: { itemId: value },
  });
  useEffect(() => {
    form.reset({ itemId: value });
  }, [value, form]);
  useEffect(() => {
    const sub = form.watch((vals) => {
      if (vals.itemId !== undefined && vals.itemId !== value) {
        onChange(vals.itemId ?? "");
      }
    });
    return () => sub.unsubscribe();
  }, [form, onChange, value]);
  return (
    <SelectInput
      control={form.control}
      name="itemId"
      label="آیتم منو"
      placeholder={items.length ? "انتخاب آیتم" : "ابتدا منو را انتخاب کنید"}
      options={items.map((i) => ({
        value: i.id,
        label: `${i.name} (${i.categoryName})`,
      }))}
    />
  );
}

function SaleQtyInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const form = useForm<SaleQtyInput, unknown, SaleQtyValues>({
    resolver: zodResolver(saleQtySchema),
    mode: "onChange",
    defaultValues: { qty: value },
  });
  useEffect(() => {
    form.reset({ qty: value });
  }, [value, form]);
  useEffect(() => {
    const sub = form.watch((vals) => {
      if (vals.qty !== undefined && String(vals.qty) !== value)
        onChange(String(vals.qty ?? "1"));
    });
    return () => sub.unsubscribe();
  }, [form, onChange, value]);
  return (
    <NumericField control={form.control} name="qty" label="تعداد فروش" />
  );
}

// Colocated zod schemas for the three wrapper forms above: an invalid entry
// is rejected with a Persian message under the field instead of travelling
// to the server first.
const menuSelectSchema = z.object({
  menuId: z.string().min(1, "لطفاً یک منو انتخاب کنید"),
});
type MenuSelectValues = z.infer<typeof menuSelectSchema>;

const itemSelectSchema = z.object({
  itemId: z.string().min(1, "لطفاً یک آیتم انتخاب کنید"),
});
type ItemSelectValues = z.infer<typeof itemSelectSchema>;

const saleQtySchema = z.object({
  qty: z.coerce
    .number()
    .int("تعداد باید عدد صحیح باشد")
    .min(1, "تعداد باید حداقل ۱ باشد"),
});
type SaleQtyValues = z.infer<typeof saleQtySchema>;
type SaleQtyInput = z.input<typeof saleQtySchema>;
// Use as: useForm<SaleQtyInput, unknown, SaleQtyValues>
