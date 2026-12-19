"use client";

import { memo, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Flame, Flower2, Leaf, MapPin, Search, Sun, Waves } from "lucide-react";
import { getUploadUrl } from "@/libs/menu-image";
import { UploadedImage } from "@/components/media/UploadedImage";
import { cn } from "@/libs/utils";
import { QuantityStepper } from "@/components/orders/CartBar";
import ItemRating from "@/components/menus/ItemRating";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { formatString } from "@/features/i18n/public-strings";
import { formatNumberFor, formatPriceFor } from "@/libs/price";
import { resolveMenuAppearance } from "@/features/menu/appearance";
import { PublicMenuProps } from "./types";
import { itemCardLayout, themeSpec } from "./theme-specs";
import type { ItemCardLayout, ThemeKickerIcon, ThemeSpec } from "./theme-specs";
import type { CartApi } from "@/components/orders/CartBar";
import type { menuType } from "@/store/menu/menuSlice";

type MenuItem = NonNullable<
  NonNullable<menuType["categories"]>[number]["items"]
>[number];

const KICKER_ICONS: Record<ThemeKickerIcon, typeof Flame> = {
  flame: Flame,
  leaf: Leaf,
  waves: Waves,
  flower: Flower2,
  sun: Sun,
};

/**
 * One menu item in whichever of the three card styles the owner picked.
 *
 * The layout comes from `itemCardLayout` (pure, shared by every theme) and the
 * palette from the theme spec, so the six themes never fork this row. Price,
 * unavailable state, stepper and rating render in every variant.
 */
const MenuItemCard = memo(function MenuItemCard({
  item,
  cart,
  qty,
  spec,
  layout,
  accentHex,
  accentOnHex,
}: {
  item: MenuItem;
  cart: CartApi | null;
  qty: number;
  spec: ThemeSpec;
  layout: ItemCardLayout;
  accentHex: string;
  accentOnHex: string;
}) {
  const { lang, strings: s } = usePublicStrings();
  const itemImage = getUploadUrl(item.image);
  const isGrid = layout.variant === "grid";
  const showInlineUnavailable = !item.available && (!isGrid || !itemImage);
  /*
   * `QuantityStepper`'s tone map is ember-based and `CartBar` is outside this
   * unit's files. Scoping the ember custom properties around the stepper makes
   * its CTA the owner's accent without editing it; the static arbitrary
   * utilities handle everything this file owns (price, pills, focus ring).
   * Its CTA text is `text-white`, so the white token is scoped to the accent's
   * readable foreground too (a light accent such as saffron needs dark text).
   */
  const stepperStyle = {
    "--color-ember-500": accentHex,
    "--color-ember-600": accentHex,
    "--color-white": accentOnHex,
  } as CSSProperties;

  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <h3 className={spec.heading}>{item.name}</h3>
        <span className="text-[color:var(--menu-accent-text)] font-bold text-sm whitespace-nowrap">
          {formatPriceFor(lang, item.price)}
        </span>
      </div>
      {item.description && (
        <p className={cn(spec.muted, "mt-1", layout.description)}>
          {item.description}
        </p>
      )}
      {showInlineUnavailable && (
        <span className={cn("inline-block mt-1", spec.unavailable)}>
          {s.menu_unavailable}
        </span>
      )}
      {item.available && (
        <div className="mt-2" style={stepperStyle}>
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
    </>
  );

  if (isGrid) {
    return (
      <article
        className={cn(
          "overflow-hidden rounded-2xl border transition-colors motion-reduce:transition-none",
          spec.cardSurface,
          !item.available && "opacity-80"
        )}
      >
        <div className="relative">
          {itemImage ? (
            <UploadedImage
              path={item.image ?? ""}
              variant={layout.imageVariant}
              alt={item.name}
              loading="lazy"
              width={layout.thumbnailWidth}
              height={layout.thumbnailHeight}
              className={cn(
                layout.thumbnail,
                spec.thumb,
                !item.available && "grayscale"
              )}
            />
          ) : (
            <div
              aria-hidden="true"
              className={cn(
                layout.thumbnail,
                spec.thumbFallback,
                !item.available && "opacity-70"
              )}
            />
          )}
          {!item.available && itemImage && (
            <span className={cn("absolute top-2 end-2", spec.unavailable)}>
              {s.menu_unavailable}
            </span>
          )}
        </div>
        <div className="p-4 space-y-1">{body}</div>
      </article>
    );
  }

  return (
    <li
      className={cn(
        layout.card,
        spec.itemHover,
        spec.rowAccent,
        "transition-colors motion-reduce:transition-none",
        !item.available && "opacity-70"
      )}
    >
      {itemImage ? (
        <UploadedImage
          path={item.image ?? ""}
          variant={layout.imageVariant}
          alt={item.name}
          loading="lazy"
          width={layout.thumbnailWidth}
          height={layout.thumbnailHeight}
          className={cn(
            layout.thumbnail,
            spec.thumb,
            !item.available && "grayscale"
          )}
        />
      ) : (
        <div
          aria-hidden="true"
          className={cn(
            layout.thumbnail,
            spec.thumbFallback,
            !item.available && "opacity-70"
          )}
        />
      )}
      <div className="flex-1 min-w-0">{body}</div>
    </li>
  );
});

/**
 * The one renderer for all six public menu themes.
 *
 * Behaviour (search, category pills, lazy sections, stepper, rating, empty
 * states) is shared verbatim; only `theme-specs.ts` class strings and the
 * card-style layout change. The owner's accent rides in as two custom
 * properties on the root, so an accent change is a style change and never a
 * new Tailwind class. Strings, direction and number formatting all come from
 * `PublicStringsProvider`; nothing here hardcodes a language or a direction.
 */
export function MenuThemeView({ menu, cart, quantities }: PublicMenuProps) {
  const { lang, strings: s, dir } = usePublicStrings();
  const appearance = resolveMenuAppearance(menu);
  const spec = themeSpec(appearance.theme);
  const layout = itemCardLayout(appearance.cardStyle);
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
    // Sections below the fold mount their cards only when they scroll near.
    // Guarded for SSR / very old browsers: without the observer the list still
    // renders once the query or the category filter makes it visible.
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

  const accentStyle = {
    "--menu-accent": appearance.accentHex,
    "--menu-accent-on": appearance.accentOnHex,
    // The fill colour is not readable as small text on every light surface;
    // the catalog ships an AA-safe text variant next to it.
    "--menu-accent-text": appearance.accentTextHex,
  } as CSSProperties;

  const KickerIcon = spec.kickerIcon ? KICKER_ICONS[spec.kickerIcon] : null;
  // A backdrop hero is painted behind the header (midnight); every other
  // composition keeps it in flow beside or above the title.
  const heroAsBackdrop = spec.heroStyle === "background";
  const kickerText = spec.kickerKey
    ? formatString(s[spec.kickerKey], {
        name: menu.name,
        count: formatNumberFor(lang, categories.length),
      })
    : null;

  const search = (
    <div className={spec.searchBox}>
      <Search
        size={18}
        className={cn(
          "absolute start-3 top-1/2 -translate-y-1/2",
          spec.searchIcon
        )}
      />
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={s[spec.searchPlaceholderKey]}
        aria-label={s.menu_search_aria}
        className={cn(
          "text-sm transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-[color:var(--menu-accent)]",
          spec.searchInput
        )}
      />
    </div>
  );

  const hero = heroImage ? (
    <UploadedImage
      path={menu.image ?? ""}
      variant="thumb"
      alt={menu.name}
      width={160}
      height={160}
      className={spec.heroFrame}
    />
  ) : (
    <div aria-hidden="true" className={spec.heroFallback} />
  );

  const kicker = kickerText ? (
    <p className={spec.kicker}>
      {KickerIcon && <KickerIcon size={14} />}
      {kickerText}
    </p>
  ) : null;

  const header =
    spec.headerLayout === "overlay" ? (
      <header className={spec.header}>
        {heroAsBackdrop && heroImage && (
          <UploadedImage
            path={menu.image ?? ""}
            variant="medium"
            alt=""
            aria-hidden="true"
            width={1280}
            height={720}
            className="absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-night-900/60 via-night-900/80 to-night-900"
        />
        <div className={spec.headerInner}>
          {kicker}
          <h1 className={spec.title}>{menu.name}</h1>
          {menu.description && (
            <p className={spec.description}>{menu.description}</p>
          )}
          {search}
        </div>
      </header>
    ) : spec.headerLayout === "banner" ? (
      <header className={spec.header}>
        <div className={spec.headerInner}>
          {kicker}
          <div className="flex items-center gap-3">
            {!heroAsBackdrop && hero}
            <h1 className={cn(spec.title, "min-w-0")}>{menu.name}</h1>
          </div>
          {menu.description && (
            <p className={spec.description}>{menu.description}</p>
          )}
          {search}
        </div>
      </header>
    ) : (
      <header className={spec.header}>
        <div className={spec.headerInner}>
          {!heroAsBackdrop && hero}
          {kicker}
          <h1 className={spec.title}>{menu.name}</h1>
          {menu.description && (
            <p className={spec.description}>{menu.description}</p>
          )}
          {search}
        </div>
      </header>
    );

  return (
    <div
      dir={dir}
      data-menu-theme={spec.id}
      data-menu-accent={appearance.accent}
      data-menu-card-style={appearance.cardStyle}
      className={cn("min-h-dvh", spec.page)}
      style={accentStyle}
    >
      {header}

      {categories.length >= spec.filterMinCategories && (
        <nav aria-label={s[spec.categoriesAriaKey]} className={spec.filterBar}>
          <div
            className={cn(
              spec.container,
              "mx-auto px-4 py-2 flex gap-2 overflow-x-auto"
            )}
          >
            <button
              type="button"
              aria-pressed={activeCat === null}
              onClick={() => setActiveCat(null)}
              className={cn(
                "shrink-0 px-4 py-1.5 rounded-full text-sm transition motion-reduce:transition-none cursor-pointer",
                activeCat === null ? spec.pillActive : spec.pillIdle
              )}
            >
              {s.menu_all_categories}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={activeCat === cat.id}
                onClick={() =>
                  setActiveCat(activeCat === cat.id ? null : cat.id)
                }
                className={cn(
                  "shrink-0 px-4 py-1.5 rounded-full text-sm transition motion-reduce:transition-none cursor-pointer",
                  activeCat === cat.id ? spec.pillActive : spec.pillIdle
                )}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </nav>
      )}

      <main className={spec.main}>
        {filtered.length === 0 && (
          <p className={cn("text-center py-10 text-sm", spec.muted)}>
            {query || activeCat ? s.menu_no_results : s.menu_empty}
          </p>
        )}
        {filtered.map((cat) => {
          const categoryImage = getUploadUrl(cat.image);
          const renderItems = showAll || visible.has(cat.id);
          const cards = renderItems
            ? cat.items.map((item) => (
                <MenuItemCard
                  key={item.id}
                  item={item}
                  cart={cart ?? null}
                  qty={quantities?.get(item.id) ?? 0}
                  spec={spec}
                  layout={layout}
                  accentHex={appearance.accentHex}
                  accentOnHex={appearance.accentOnHex}
                />
              ))
            : null;
          return (
            <section
              key={cat.id}
              id={`cat-${cat.id}`}
              data-cat-id={cat.id}
              aria-label={cat.name}
              className={spec.section}
            >
              <div className={spec.sectionHeader}>
                {categoryImage ? (
                  <UploadedImage
                    path={cat.image ?? ""}
                    variant="thumb"
                    alt={cat.name}
                    width={48}
                    height={48}
                    className={spec.categoryImage}
                  />
                ) : (
                  <div aria-hidden="true" className={spec.categoryFallback} />
                )}
                <h2 className={spec.sectionTitle}>{cat.name}</h2>
                {spec.sectionRule && (
                  <span aria-hidden="true" className={spec.sectionRule} />
                )}
                <span className={spec.sectionCount}>
                  {formatString(s.menu_items_count, {
                    count: formatNumberFor(lang, cat.items.length),
                  })}
                </span>
              </div>
              {layout.variant === "grid" ? (
                <div className={layout.items}>{cards}</div>
              ) : (
                <ul className={cn(layout.items, spec.divider)}>{cards}</ul>
              )}
            </section>
          );
        })}
      </main>

      <footer className={spec.footer}>
        <p className={spec.footerText}>
          <MapPin size={12} className="shrink-0" />
          {formatString(s[spec.footerKey], { name: menu.name })}
        </p>
      </footer>
    </div>
  );
}

export default memo(MenuThemeView);
