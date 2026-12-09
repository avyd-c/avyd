"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export interface CartSelection {
  groupName: string;
  optionName: string;
}

export interface CartLine {
  menuItemId: string;
  name: string;
  unitPrice: number;
  qty: number;
  /**
   * Single-select picks, sorted by group name. Absent/empty = no
   * customisation (every line written before option groups existed reads
   * back as `[]`). The stored `unitPrice` is a display estimate only —
   * the server recomputes `(base + ΣpriceDelta) * qty` at order time.
   */
  selections?: CartSelection[];
}

/**
 * Canonical form of a line's picks: cleaned, copied and sorted by group
 * name (then option name), so two taps with the same picks in a different
 * order still merge into one line.
 */
export function normalizeSelections(
  selections: CartSelection[] | null | undefined
): CartSelection[] {
  if (!Array.isArray(selections)) return [];
  return selections
    .filter(
      (s) =>
        typeof s?.groupName === "string" &&
        typeof s?.optionName === "string" &&
        s.groupName.trim() !== "" &&
        s.optionName.trim() !== ""
    )
    .map((s) => ({ groupName: s.groupName, optionName: s.optionName }))
    .sort((a, b) =>
      a.groupName < b.groupName
        ? -1
        : a.groupName > b.groupName
          ? 1
          : a.optionName < b.optionName
            ? -1
            : a.optionName > b.optionName
              ? 1
              : 0
    );
}

/**
 * Identity of a cart line: the item plus its sorted picks. Different picks
 * on the same item are different lines — this mirrors the server's
 * canonical merge (item + sorted selections).
 */
export function lineKey(
  menuItemId: string,
  selections: CartSelection[] | null | undefined
): string {
  const norm = normalizeSelections(selections);
  return `${menuItemId}::${norm.map((s) => `${s.groupName}=${s.optionName}`).join("|")}`;
}

function cartKey(slug: string): string {
  return `avyd:cart:${slug}`;
}

function readCart(slug: string): CartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(cartKey(slug));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CartLine[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (l) =>
          typeof l?.menuItemId === "string" &&
          Number.isFinite(Number(l?.qty)) &&
          Number(l.qty) > 0
      )
      .map((l) => ({ ...l, selections: normalizeSelections(l.selections) }));
  } catch {
    return [];
  }
}

function writeCart(slug: string, lines: CartLine[]) {
  try {
    window.localStorage.setItem(cartKey(slug), JSON.stringify(lines));
  } catch {
    // Storage full/blocked — cart still works in memory for this session.
  }
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.qty, 0);
}

export function cartSubtotal(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
}

/**
 * Total quantity per menu item in one pass.
 *
 * The menu themes ask "how many of this item are in the cart?" for every row
 * on every render. Filtering `lines` per row made that O(items × lines) on
 * each cart tap; one map makes each answer O(1) (#267).
 */
export function buildQtyByItem(lines: CartLine[]): Map<string, number> {
  const byItem = new Map<string, number>();
  for (const line of lines) {
    byItem.set(
      line.menuItemId,
      (byItem.get(line.menuItemId) ?? 0) + line.qty
    );
  }
  return byItem;
}

/**
 * Per-menu cart persisted in localStorage under `avyd:cart:<slug>`.
 */
export function useCart(slug: string) {
  const [lines, setLines] = useState<CartLine[]>([]);

  useEffect(() => {
    setLines(readCart(slug));
  }, [slug]);

  const add = useCallback(
    (line: Omit<CartLine, "qty">, qty = 1) => {
      const selections = normalizeSelections(line.selections);
      const key = lineKey(line.menuItemId, selections);
      setLines((prev) => {
        const found = prev.find(
          (l) => lineKey(l.menuItemId, l.selections) === key
        );
        const next = found
          ? prev.map((l) =>
              lineKey(l.menuItemId, l.selections) === key
                ? {
                    ...l,
                    qty: l.qty + qty,
                    name: line.name,
                    unitPrice: line.unitPrice,
                    selections,
                  }
                : l
            )
          : [...prev, { ...line, selections, qty }];
        writeCart(slug, next);
        return next;
      });
    },
    [slug]
  );

  const setQty = useCallback(
    (
      menuItemId: string,
      qty: number,
      selections?: CartSelection[] | null
    ) => {
      const key = lineKey(menuItemId, selections);
      setLines((prev) => {
        const next =
          qty <= 0
            ? prev.filter((l) => lineKey(l.menuItemId, l.selections) !== key)
            : prev.map((l) =>
                lineKey(l.menuItemId, l.selections) === key ? { ...l, qty } : l
              );
        writeCart(slug, next);
        return next;
      });
    },
    [slug]
  );

  const remove = useCallback(
    (menuItemId: string, selections?: CartSelection[] | null) =>
      setQty(menuItemId, 0, selections),
    [setQty]
  );

  const clear = useCallback(() => {
    setLines([]);
    writeCart(slug, []);
  }, [slug]);

  const qtyMap = useMemo(() => buildQtyByItem(lines), [lines]);
  const qtyOf = useCallback(
    (menuItemId: string) => qtyMap.get(menuItemId) ?? 0,
    [qtyMap]
  );

  const count = useMemo(() => cartCount(lines), [lines]);
  const subtotal = useMemo(() => cartSubtotal(lines), [lines]);

  return { lines, add, setQty, remove, clear, qtyOf, count, subtotal };
}
