import { describe, expect, it } from "vitest";
import { getMenu, getMenus } from "./action";
import reducer, {
  clearMenu,
  type menuType,
  type menusListItemType,
} from "./menuSlice";

/**
 * Menu slice request-ordering pins (#499): async thunk answers arrive in
 * completion order, not request order, so only the newest `getMenu` /
 * `getMenus` request may commit its answer. The edit page keeps its own
 * route-id guard on top of this.
 */

const fullMenu = (id: string): menuType => ({
  id,
  name: `menu ${id}`,
  userId: "user-1",
  image: "",
  slug: `slug-${id}`,
  theme: "classic",
  description: "",
  languages: ["fa"],
  defaultLanguage: "fa",
  categoriesCount: 0,
  itemsCount: 0,
  categories: [],
});

const listRow = (id: string): menusListItemType => ({
  id,
  name: `menu ${id}`,
  image: "",
  slug: `slug-${id}`,
  theme: "classic",
  description: "",
  languages: ["fa"],
  defaultLanguage: "fa",
  categoriesCount: 0,
  itemsCount: 0,
});

const menuArgA = "menu-a";
const menuArgB = "menu-b";
const menuPendingA = getMenu.pending("req-menu-a", menuArgA);
const menuPendingB = getMenu.pending("req-menu-b", menuArgB);
const menuFulfilledA = getMenu.fulfilled(
  { data: fullMenu(menuArgA), message: "ok" },
  "req-menu-a",
  menuArgA
);
const menuFulfilledB = getMenu.fulfilled(
  { data: fullMenu(menuArgB), message: "ok" },
  "req-menu-b",
  menuArgB
);

const listArgA = { page: 3, limit: 8 };
const listArgB = { page: 2, limit: 8, search: "x" };
const listPendingA = getMenus.pending("req-list-a", listArgA);
const listPendingB = getMenus.pending("req-list-b", listArgB);
const listFulfilledA = getMenus.fulfilled(
  {
    data: [listRow("old-page-row")],
    meta: { total: 16, page: 3, limit: 8 },
    message: "ok",
  },
  "req-list-a",
  listArgA
);
const listFulfilledB = getMenus.fulfilled(
  {
    data: [listRow("new-page-row")],
    meta: { total: 1, page: 2, limit: 8 },
    message: "ok",
  },
  "req-list-b",
  listArgB
);

describe("menuSlice request ordering", () => {
  it("applies only the newest fulfilled getMenu request", () => {
    let state = reducer(undefined, menuPendingA);
    state = reducer(state, menuPendingB);
    const beforeStale = state;
    state = reducer(state, menuFulfilledA);

    // The slower answer for the menu the route already left is stale.
    expect(state).toEqual(beforeStale);
    expect(state.menu).toBeNull();
    expect(state.pending).toBe(true);

    state = reducer(state, menuFulfilledB);
    expect(state.menu?.id).toBe(menuArgB);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("clearMenu invalidates the latest id so a late getMenu answer cannot re-commit", () => {
    let state = reducer(undefined, menuPendingA);
    state = reducer(state, menuFulfilledA);
    expect(state.menu?.id).toBe(menuArgA);

    state = reducer(state, clearMenu());
    const cleared = state;
    // The same request id lands after the page unmounted: it is no longer
    // "latest", so the cleared menu must stay cleared.
    state = reducer(state, menuFulfilledA);

    expect(state.menu).toBeNull();
    expect(state).toEqual(cleared);
  });

  it("ignores a stale getMenu rejection while the newest is in flight", () => {
    let state = reducer(undefined, menuPendingA);
    state = reducer(state, menuPendingB);
    state = reducer(
      state,
      getMenu.rejected(new Error("stale"), "req-menu-a", menuArgA, {
        statusCode: 500,
      })
    );

    expect(state.pending).toBe(true);
    expect(state.error).toBeNull();
    expect(state.lastError).toBeNull();

    state = reducer(
      state,
      getMenu.rejected(new Error("newest"), "req-menu-b", menuArgB)
    );
    expect(state.pending).toBe(false);
    expect(state.error?.message).toBe("newest");
  });

  it("applies only the newest fulfilled getMenus request", () => {
    let state = reducer(undefined, listPendingA);
    state = reducer(state, listPendingB);
    const beforeStale = state;
    state = reducer(state, listFulfilledA);

    // A late page-3 answer must not paint rows under the page-2 pager.
    expect(state).toEqual(beforeStale);
    expect(state.menus).toEqual([]);
    expect(state.menusPage).toBe(1);
    expect(state.menusTotal).toBe(0);
    expect(state.pending).toBe(true);

    state = reducer(state, listFulfilledB);
    expect(state.menus.map((menu) => menu.id)).toEqual(["new-page-row"]);
    expect(state.menusPage).toBe(2);
    expect(state.menusTotal).toBe(1);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });
});
