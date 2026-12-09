"use client";

import { memo, useMemo, useState, useEffect } from "react";
import { Search, Flame } from "lucide-react";
import Image from "next/image";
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

const MidnightItemRow = memo(function MidnightItemRow({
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
    <article
      className={cn(
        "rounded-2xl overflow-hidden border bg-night-800 transition motion-reduce:transition-none",
        item.available
          ? "border-white/10 hover:border-amber-400/40 hover:shadow-lg hover:shadow-amber-400/5"
          : "border-white/10 opacity-70"
      )}
    >
      {itemImage ? (
        <div className="relative h-40">
          <UploadedImage
            path={item.image ?? ""}
            variant="medium"
            alt={item.name}
            loading="lazy"
            width={640}
            height={360}
            className={cn(
              "h-full w-full object-cover",
              !item.available && "grayscale"
            )}
          />
          {!item.available && (
            <span className="absolute top-2 right-2 text-xs text-white bg-red-500 rounded-full px-2.5 py-1">
              {s.menu_unavailable}
            </span>
          )}
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="h-40 bg-white/5 border-b border-white/10"
        />
      )}
      <div className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold text-stone-100 text-sm md:text-base">
            {item.name}
          </h3>
          <span className="text-amber-400 font-bold text-sm whitespace-nowrap">
            {formatPriceFor(lang, item.price)}
          </span>
        </div>
        {item.description && (
          <p className="text-xs text-stone-400 leading-relaxed line-clamp-2">
            {item.description}
          </p>
        )}
        {!item.available && !itemImage && (
          <span className="inline-block text-xs text-red-400">
            {s.menu_unavailable}
          </span>
        )}
        {item.available && (
          <div className="pt-1">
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
    </article>
  );
});

function MidnightMenuTheme({ menu, cart, quantities }: PublicMenuProps) {
  const { lang, strings: s } = usePublicStrings();
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const categories = useMemo(() => menu.categories ?? [], [menu.categories]);

  const heroImage = getUploadUrl(menu.image);

  const filtered = useMemo(() => {
    const q = query.trim();
    let list = activeCat
      ? categories.filter((c) => c.id === activeCat)
      : categories;
    if (q) {
      list = list
        .map((cat) => ({
          ...cat,
          items: cat.items.filter(
            (it) => it.name.includes(q) || it.description?.includes(q)
          ),
        }))
        .filter((cat) => cat.items.length > 0);
    }
    return list;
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
    <div className="min-h-dvh bg-night-900 text-stone-100">
      <header className="relative overflow-hidden">
        {heroImage ? (
          <Image
            src={heroImage}
            alt=""
            unoptimized
            aria-hidden="true"
            width={1280}
            height={720}
            className="absolute inset-0 h-full w-full object-cover opacity-30"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-b from-night-900/60 via-night-900/80 to-night-900" />
        <div className="relative max-w-5xl mx-auto px-4 pt-14 pb-8 space-y-4">
          <p className="flex items-center gap-1 text-amber-400 text-xs font-semibold tracking-wide">
            <Flame size={14} />
            {s.menu_digital_menu}
          </p>
          <h1 className="text-4xl md:text-5xl font-extrabold text-stone-100 leading-tight">
            {menu.name}
          </h1>
          {menu.description && (
            <p className="text-sm md:text-base text-stone-400 leading-relaxed max-w-2xl">
              {menu.description}
            </p>
          )}
          <div className="relative max-w-md">
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={s.menu_search_placeholder_short}
              aria-label={s.menu_search_aria}
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-white/10 bg-night-800 text-stone-100 placeholder:text-stone-500 focus:ring-2 focus:ring-amber-400 focus:outline-none text-sm transition motion-reduce:transition-none"
            />
          </div>
        </div>
      </header>

      {categories.length > 0 && (
        <div className="sticky top-0 z-10 bg-night-900 border-b border-white/10">
          <div
            className="max-w-5xl mx-auto px-4 py-3 flex gap-2 overflow-x-auto"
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
                  ? "bg-amber-400 text-zinc-950 font-semibold"
                  : "bg-night-800 border border-white/10 text-stone-300 hover:border-amber-400/50"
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
                    ? "bg-amber-400 text-zinc-950 font-semibold"
                    : "bg-night-800 border border-white/10 text-stone-300 hover:border-amber-400/50"
                )}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-10">
        {filtered.length === 0 && (
          <p className="text-center py-10 text-sm text-stone-500">
            {query || activeCat ? s.menu_no_results : s.menu_empty}
          </p>
        )}
        {filtered.map((cat) => {
          const categoryImage = getUploadUrl(cat.image);
          const renderItems = showAll || visible.has(cat.id);
          return (
            <section key={cat.id} aria-label={cat.name} data-cat-id={cat.id}>
              <div className="flex items-center gap-3 mb-4">
                {categoryImage ? (
                  <UploadedImage
                    path={cat.image ?? ""}
                    variant="thumb"
                    alt={cat.name}
                    width={44}
                    height={44}
                    className="w-11 h-11 rounded-xl object-cover border border-white/10"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-11 h-11 rounded-xl bg-white/5 border border-white/10"
                  />
                )}
                <h2 className="text-xl font-bold text-stone-100">{cat.name}</h2>
                <span className="h-px flex-1 bg-white/10" aria-hidden="true" />
                <span className="text-xs text-stone-500">
                  {formatString(s.menu_items_count, {
                    count: formatNumberFor(lang, cat.items.length),
                  })}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {renderItems &&
                  cat.items.map((item) => (
                    <MidnightItemRow
                      key={item.id}
                      item={item}
                      cart={cart ?? null}
                      qty={quantities?.get(item.id) ?? 0}
                    />
                  ))}
              </div>
            </section>
          );
        })}
      </main>

      <footer className="border-t border-white/10">
        <p className="max-w-5xl mx-auto px-4 py-6 text-center text-xs text-stone-500">
          {formatString(s.menu_footer_midnight, { name: menu.name })}
        </p>
      </footer>
    </div>
  );
}

export default memo(MidnightMenuTheme);