"use client";

import { ArrowRight, CheckCircle2, Pencil } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearMenu } from "@/store/menu/menuSlice";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { PublicLinkBox } from "@/components/menus/PublicLinkBox";
import { getUploadUrl } from "@/libs/menu-image";
import { formatPrice } from "@/libs/price";
import { MENU_THEME_OPTIONS, normalizeMenuTheme } from "@/features/menu/themes";

interface MenuPreviewStepProps {
  prevStep: () => void;
  editMenu: () => void;
}

export default function MenuPreviewStep({
  prevStep,
  editMenu,
}: MenuPreviewStepProps) {
  const menu = useAppSelector((state) => state.menu.menu);
  const router = useRouter();
  const dispatch = useAppDispatch();

  const categories = menu?.categories ?? [];
  const itemsCount = categories.reduce((acc, c) => acc + c.items.length, 0);

  const finish = () => {
    dispatch(clearMenu());
    router.push("/dashboard/menus");
  };

  if (!menu) {
    return (
      <Card className="text-center space-y-4">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          منویی ساخته نشده است. از مرحله اول شروع کنید.
        </p>
        <Button type="button" onClick={editMenu}>
          بازگشت به شروع
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl md:text-2xl font-bold text-stone-900 dark:text-stone-100">
          بازبینی و اتمام
        </h2>
        <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
          خلاصه منو را بررسی کنید و در صورت نیاز به مرحله قبل برگردید.
        </p>
      </div>

      <Card className="space-y-4 p-4">
        <PublicLinkBox slug={menu.slug} />
        <div className="flex items-center gap-4">
          {menu.image && (
            <Image
              src={getUploadUrl(menu.image)}
              alt={menu.name}
              width={80}
              height={80}
              // Backend bytes — unoptimized (see GalleryPickerDialog).
              unoptimized
              className="w-20 h-20 rounded-2xl object-cover border border-stone-200 dark:border-white/10"
            />
          )}
          <div className="flex-1 min-w-0">
            <h3 className="text-xl font-bold text-stone-900 dark:text-stone-100">
              {menu.name}
            </h3>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
              {categories.length} دسته • {itemsCount} آیتم • قالب{" "}
              {MENU_THEME_OPTIONS.find(
                (t) => t.id === normalizeMenuTheme(menu.theme)
              )?.label}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={editMenu}
            className="gap-1 shrink-0"
          >
            <Pencil size={15} /> ویرایش نام
          </Button>
        </div>

        <div className="space-y-4">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-4"
            >
              <div className="flex items-center gap-3 mb-3">
                {cat.image && (
                  <Image
                    src={getUploadUrl(cat.image)}
                    alt={cat.name}
                    width={40}
                    height={40}
                    // Backend bytes — unoptimized (see GalleryPickerDialog).
                    unoptimized
                    className="w-10 h-10 rounded-lg object-cover border border-stone-200 dark:border-white/10"
                  />
                )}
                <span className="font-semibold text-stone-900 dark:text-stone-100">
                  {cat.name}
                </span>
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  ({cat.items.length} آیتم)
                </span>
              </div>
              {cat.items.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  آیتمی ثبت نشده است.
                </p>
              ) : (
                <ul className="space-y-2">
                  {cat.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 flex-wrap text-sm"
                    >
                      <span className="text-stone-700 dark:text-stone-300 min-w-0 flex-1">
                        {item.name}
                        {!item.available && (
                          <span className="text-xs text-red-600 dark:text-red-400 ms-1">
                            (ناموجود)
                          </span>
                        )}
                      </span>
                      <span className="text-stone-500 dark:text-stone-400 text-xs">
                        {formatPrice(item.price)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}

          {categories.length === 0 && (
            <p className="text-sm text-stone-500 dark:text-stone-400 text-center py-4">
              دسته‌ای ثبت نشده است.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-green-200 dark:border-green-500/20 bg-green-50 dark:bg-green-500/10 text-green-800 dark:text-green-300 px-4 py-3 text-sm">
          <CheckCircle2 size={18} className="shrink-0" />
          منوی شما آماده است. با زدن «اتمام» به لیست منوها برمی‌گردید.
        </div>
      </Card>

      <div className="flex justify-between items-center flex-wrap gap-2">
        <Button type="button" onClick={finish} className="gap-2">
          اتمام و مشاهده منوها
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={prevStep}
          className="gap-2"
        >
          بازگشت
          <ArrowRight size={16} />
        </Button>
      </div>
    </div>
  );
}
