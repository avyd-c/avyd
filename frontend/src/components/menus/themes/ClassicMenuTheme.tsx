"use client";

import { memo, useMemo, useState, useEffect } from "react";
import { Search, MapPin } from "lucide-react";
import { getUploadUrl } from "@/libs/menu-image";
import { UploadedImage } from "@/components/media/UploadedImage";
import { cn } from "@/libs/utils";
import { QuantityStepper } from "@/components/orders/CartBar";
import ItemRating from "@/components/menus/ItemRating";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { formatString } from "@/features/i18n/public-strings";
import { formatNumberFor, formatPriceFor } from "@/libs/price";
import { PublicMenuProps } from "./types";
import type { CartApi } from "@/components/orders/CartBar";
import type { menuType } from "@/store/menu/menuSlice";

type MenuItem = NonNullable<
  NonNullable<menuType["categories"]>[number]["items"]
>[number];

const ClassicItemRow = memo(function ClassicItemRow({
  item,
  cart,
  qty,
}: {
  item: MenuItem;
  cart: CartApi | null;
  qty: number;
}) {
  const { lang, strings: s } = usePublicStrings();
  const itemImage = getUploadUrl(item.image);
  return (
    <li className="p-4 flex gap-3 hover:bg-stone-50 transition-colors motion-reduce:transition-none">
      {itemImage ? (
        <UploadedImage
          path={item.image ?? ""}
          variant="thumb"
          alt={item.name}
          loading="lazy"
          width={80}
          height={80}
          className={cn(
            "w-20 h-20 rounded-xl object-cover border border-stone-200 shrink-0",
            !item.available && "grayscale opacity-60"
          )}
        />
      ) : (
        <div
          aria-hidden="true"
          className={cn(
            "w-20 h-20 rounded-xl bg-sand-50 border border-stone-200 shrink-0",
            !item.available && "opacity-60"
          )}
        />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold text-stone-800 text-sm md:text-base">
            {item.name}
          </h3>
          <span className="text-ember-700 font-bold text-sm whitespace-nowrap">
            {formatPriceFor(lang, item.price)}
          </span>
        </div>
        {item.description && (
          <p className="text-xs text-stone-500 mt-1 leading-relaxed line-clamp-2">
            {item.description}
          </p>
        )}
        {!item.available && (
          <span className="inline-block mt-1 text-xs text-red-700 bg-red-50 border border-red-100 rounded-full px-2 py-0.5">
            {s.menu_unavailable}
          </span>
        )}
        {item.available && (
          <div className="mt-2">
            <QuantityStepper
              cart={cart}
              menuItemId={item.id}
              name={item.name}
              price={item.price}
              available={item.available}
              qty={qty}
            />
          </div>
        )}
        <ItemRating itemId={item.id} />
      </div>
    </li>
  );
});

function ClassicMenuTheme({ menu, cart, quantities }: PublicMenuProps) {
  const { lang, strings: s } = usePublicStrings();
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const categories = useMemo(() => menu.categories ?? [], [menu.categories]);

  const heroImage = getUploadUrl(menu.image);

  const filtered = useMemo(() => {
    const q = query.trim();
    const list = activeCat
      ? categories.filter((c) => c.id === activeCat)
      : categories;
    if (!q) return list;
    return list
      .map((cat) => ({
        ...cat,
        items: cat.items.filter(
          (it) => it.name.includes(q) || it.description?.includes(q)
        ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, query, activeCat]);

  const [visible, setVisible] = useState<Set<string>>(() =>
    new Set(categories[0] ? [categories[0].id] : [])
  );

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const id = e.target.getAttribute("data-cat-id");
            if (id)
              setVisible((prev) => {
                if (prev.has(id)) return prev;
                const next = new Set(prev);
                next.add(id);
                return next;
              });
          }
        });
      },
      { rootMargin: "200px" }
    );
    const els = document.querySelectorAll("[data-cat-id]");
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [filtered]);

  const showAll = query.trim() !== "" || activeCat !== null;

  return (
    <div className="min-h-dvh bg-amber-50 text-stone-800">
      <header className="relative overflow-hidden bg-gradient-to-b from-ember-100 via-amber-50 to-amber-50">
        <div className="max-w-3xl mx-auto px-4 pt-10 pb-6 text-center space-y-4">
          {heroImage ? (
            <UploadedImage
              path={menu.image ?? ""}
              variant="thumb"
              alt={menu.name}
              width={112}
              height={112}
              className="w-28 h-28 rounded-full object-cover mx-auto border-4 border-white shadow-lg"
            />
          ) : (
            <div
              aria-hidden="true"
              className="w-28 h-28 rounded-full mx-auto border-4 border-white shadow-lg bg-ember-100"
            />
          )}
          <h1 className="text-3xl md:text-4xl font-extrabold text-stone-900">
            {menu.name}
          </h1>
          {menu.description && (
            <p className="text-sm md:text-base text-stone-500 leading-relaxed max-w-xl mx-auto">
              {menu.description}
            </p>
          )}
          <div className="relative max-w-md mx-auto">
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={s.menu_search_placeholder}
              aria-label={s.menu_search_aria}
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 bg-white text-stone-900 placeholder:text-stone-500 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm transition motion-reduce:transition-none"
            />
          </div>
        </div>
      </header>

      {categories.length > 1 && (
        <nav
          aria-label={s.menu_category_filter_aria}
          className="sticky top-0 z-10 bg-amber-50 border-b border-stone-200"
        >
          <div
            className="max-w-3xl mx-auto px-4 py-2 flex gap-2 overflow-x-auto"
            role="tablist"
            aria-label={s.menu_category_filter_aria}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCat === null}
              onClick={() => setActiveCat(null)}
              className={cn(
                "shrink-0 px-4 py-1.5 rounded-full text-sm transition motion-reduce:transition-none cursor-pointer",
                activeCat === null
                  ? "bg-ember-500 text-white font-semibold border border-ember-500"
                  : "bg-white border border-stone-200 text-stone-700 hover:bg-ember-500 hover:text-white hover:border-ember-500"
              )}
            >
              {s.menu_all_categories}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCat === cat.id}
                onClick={() =>
                  setActiveCat(activeCat === cat.id ? null : cat.id)
                }
                className={cn(
                  "shrink-0 px-4 py-1.5 rounded-full text-sm transition motion-reduce:transition-none cursor-pointer",
                  activeCat === cat.id
                    ? "bg-ember-500 text-white font-semibold border border-ember-500"
                    : "bg-white border border-stone-200 text-stone-700 hover:bg-ember-500 hover:text-white hover:border-ember-500"
                )}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </nav>
      )}

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {filtered.length === 0 && (
          <p className="text-center py-10 text-sm text-stone-500">
            {query || activeCat ? s.menu_no_results : s.menu_empty}
          </p>
        )}
        {filtered.map((cat) => {
          const categoryImage = getUploadUrl(cat.image);
          const renderItems = showAll || visible.has(cat.id);
          return (
            <section
              key={cat.id}
              id={`cat-${cat.id}`}
              data-cat-id={cat.id}
              aria-label={cat.name}
              className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden scroll-mt-20"
            >
              <div className="flex items-center gap-3 p-4 border-b border-stone-200 bg-sand-50">
                {categoryImage ? (
                  <UploadedImage
                    path={cat.image ?? ""}
                    variant="thumb"
                    alt={cat.name}
                    width={48}
                    height={48}
                    className="w-12 h-12 rounded-xl object-cover border border-stone-200"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-12 h-12 rounded-xl bg-ember-100 border border-stone-200"
                  />
                )}
                <h2 className="text-lg font-bold text-stone-900">{cat.name}</h2>
                <span className="text-xs text-stone-500 ms-auto">
                  {formatString(s.menu_items_count, {
                    count: formatNumberFor(lang, cat.items.length),
                  })}
                </span>
              </div>
              <ul className="divide-y divide-stone-100">
                {renderItems &&
                  cat.items.map((item) => (
                    <ClassicItemRow
                      key={item.id}
                      item={item}
                      cart={cart ?? null}
                      qty={quantities?.get(item.id) ?? 0}
                    />
                  ))}
              </ul>
            </section>
          );
        })}
      </main>

      <footer className="max-w-3xl mx-auto px-4 pb-10 text-center">
        <p className="text-xs text-stone-500 flex items-center justify-center gap-1">
          <MapPin size={12} />
          {formatString(s.menu_footer_classic, { name: menu.name })}
        </p>
      </footer>
    </div>
  );
}

export default memo(ClassicMenuTheme);