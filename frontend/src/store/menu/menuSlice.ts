import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { TranslationEntry } from "@/features/menu/languages";
import type { MenuTranslateMenuSummary } from "@/features/menu/schemas";
import {
  writeMenuCache,
  type PublicMenuCache,
} from "@/features/menu/cache";
import {
  createCategory,
  createItem,
  createMenu,
  deleteCategory,
  deleteItem,
  deleteMenu,
  getMenu,
  getMenus,
  getPublicMenu,
  translateMenu,
  translateMenuText,
  updateCategory,
  updateItem,
  updateMenu,
} from "./action";

export type menuItemType = {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  available: boolean;
  translations?: TranslationEntry[];
  /**
   * Customisation groups from the backend (#125, max 10, verbatim on the
   * public projection). Absent on legacy items — readers use `?? []`.
   */
  optionGroups?: ItemOptionGroupType[];
};

/**
 * One pick inside an option group. The client never sends money for these —
 * the server resolves `priceDelta` from the stored group at order time.
 */
export type ItemOptionType = {
  name: string;
  priceDelta: number;
};

/** Single-select group on a menu item (`required` blocks add-to-cart). */
export type ItemOptionGroupType = {
  name: string;
  required: boolean;
  options: ItemOptionType[];
};

export type menuCategoryType = {
  id: string;
  name: string;
  image: string;
  items: menuItemType[];
  translations?: TranslationEntry[];
};

/**
 * The owner's business config as the public menu exposes it (#205).
 *
 * Additive on `GET /menu/public/:slug`: an old cached menu has no `business`
 * at all, and an empty config is permissive (`[]` = everything enabled), so
 * readers always treat an absent field as "no restriction".
 */
export type menuBusinessType = {
  /** `HH:MM-HH:MM` per day; an absent day is closed. */
  workingHours?: Record<string, string>;
  workingDays: string[];
  orderingMethods: string[];
  /** Effective order types: `dine_in` | `takeaway` | `delivery`. */
  orderTypes: string[];
  paymentMethods: string[];
};

export type menuType = {
  id: string;
  name: string;
  userId: string;
  image: string;
  slug: string;
  orderingEnabled?: boolean;
  business?: menuBusinessType;
  theme: string;
  /**
   * Appearance overrides from the wire: `null`/absent means the theme decides
   * (see `features/menu/appearance.ts`). Unknown values are normalized on read.
   */
  accent?: string | null;
  cardStyle?: string | null;
  description: string;
  languages: string[];
  defaultLanguage: string;
  translations?: TranslationEntry[];
  lang?: string;
  categoriesCount: number;
  itemsCount: number;
  categories: menuCategoryType[];
};

export type menusListItemType = {
  id: string;
  name: string;
  image: string;
  slug: string;
  theme: string;
  description: string;
  languages: string[];
  defaultLanguage: string;
  categoriesCount: number;
  itemsCount: number;
};

export interface MenuState {
  menu: menuType | null;
  menus: menusListItemType[];
  menusTotal: number;
  menusPage: number;
  menusLimit: number;
  /**
   * Last-good public menus keyed by `slug:lang` (see `features/menu/cache.ts`).
   *
   * A visitor who has opened a menu once keeps a persisted copy here across
   * reloads (only this subset is persisted — see `store/index.ts` — so
   * `pending` / `error` never survive a reload). The offline *read* path is
   * the service worker (`public/sw.js`): stale-while-revalidate for
   * `GET /menu/public/...` plus the `/menu/:slug` shell fallback. The page
   * itself renders the server-painted prop instantly and swaps in the redux
   * copy only on a same-slug, same-language quiet refresh.
   */
  menuCache: PublicMenuCache<menuType>;
  /**
   * Request id of the newest in-flight `getMenu` / `getMenus` (#499).
   *
   * Thunk answers arrive in completion order, not request order: a slower
   * request for the menu the owner already left could otherwise commit after
   * the fresh one and repaint the editor with another menu's tree (or the
   * list with another page's rows). Pending records the latest id and only
   * that id may commit its fulfilled/rejected action. Transient by nature:
   * the persisted `menu` subset is only `menuCache` (see `store/index.ts`).
   */
  latestGetMenuRequestId: string | null;
  latestGetMenusRequestId: string | null;
  pending: boolean;
  /**
   * Loading flag for `translateMenuText` alone.
   *
   * Deliberately separate from `pending`: the shared flag is already flipped by
   * every other thunk on this slice, and a translation running while an item is
   * being saved would otherwise disable the whole item form's submit button and
   * park the save on a spinner for a request the owner never waited on. It also
   * never touches `error` — a failed translation is reported by the caller that
   * asked for it, not by writing a stale error into a form that is fine.
   */
  translatePending: boolean;
  error: SerializedError | null;
  /**
   * The raw rejection behind `error`. RTK's `SerializedError` keeps only
   * name/message/stack, so the envelope's `statusCode` (a 403, a plan limit)
   * survives only here.
   */
  lastError: unknown;
}

export const initialMenuState: MenuState = {
  menu: null,
  menus: [],
  menusTotal: 0,
  menusPage: 1,
  menusLimit: 20,
  menuCache: {},
  latestGetMenuRequestId: null,
  latestGetMenusRequestId: null,
  error: null,
  lastError: null,
  pending: false,
  translatePending: false,
};

function setPending(state: MenuState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: MenuState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setFullMenu(state: MenuState, payload: unknown) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
  const data = dataOf(payload);
  if (
    typeof data === "object" &&
    data !== null &&
    "id" in data &&
    "categories" in data &&
    Array.isArray((data as menuType).categories)
  ) {
    state.menu = data as menuType;
    // Every menu that renders is one the visitor may need offline. The cast
    // reads the immer draft as the plain map it is at runtime.
    state.menuCache = writeMenuCache<menuType>(
      state.menuCache as PublicMenuCache<menuType>,
      data as menuType
    );
  }
}

const dataOf = (payload: unknown) =>
  (payload as { data?: unknown })?.data;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number; page: number; limit: number } })
    ?.meta;

const menuSlice = createSlice({
  name: "menu",
  initialState: initialMenuState,
  reducers: {
    clearMenu(state) {
      state.menu = null;
      // Leaving the page must also invalidate the in-flight getMenu (#499):
      // an answer that lands after unmount would otherwise still match
      // "latest" and re-commit the menu this clear just dropped.
      state.latestGetMenuRequestId = null;
    },
  },
  extraReducers(builder) {
    builder.addCase(createMenu.pending, setPending);
    builder.addCase(createMenu.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(createMenu.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(updateMenu.pending, setPending);
    builder.addCase(updateMenu.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(updateMenu.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(getMenu.pending, (state, action) => {
      state.latestGetMenuRequestId = action.meta.requestId;
      setPending(state);
    });
    builder.addCase(getMenu.fulfilled, (state, action) => {
      // A slower answer for the menu the route already left is stale.
      if (action.meta.requestId !== state.latestGetMenuRequestId) return;
      setFullMenu(state, action.payload);
    });
    builder.addCase(getMenu.rejected, (state, action) => {
      // A stale rejection must not paint an error over the newer request.
      if (action.meta.requestId !== state.latestGetMenuRequestId) return;
      setRejected(state, action);
    });

    builder.addCase(getPublicMenu.pending, setPending);
    builder.addCase(getPublicMenu.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(getPublicMenu.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(createCategory.pending, setPending);
    builder.addCase(createCategory.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(createCategory.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(updateCategory.pending, setPending);
    builder.addCase(updateCategory.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(updateCategory.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(deleteCategory.pending, setPending);
    builder.addCase(deleteCategory.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(deleteCategory.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(createItem.pending, setPending);
    builder.addCase(createItem.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(createItem.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(updateItem.pending, setPending);
    builder.addCase(updateItem.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(updateItem.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(deleteItem.pending, setPending);
    builder.addCase(deleteItem.fulfilled, (state, action) =>
      setFullMenu(state, action.payload)
    );
    builder.addCase(deleteItem.rejected, (state, action) =>
      setRejected(state, action)
    );

    builder.addCase(getMenus.pending, (state, action) => {
      state.latestGetMenusRequestId = action.meta.requestId;
      setPending(state);
    });
    builder.addCase(getMenus.fulfilled, (state, action) => {
      // A page/search change can leave an older list request in flight; only
      // the newest one may repaint the rows and their pager.
      if (action.meta.requestId !== state.latestGetMenusRequestId) return;
      state.pending = false;
      state.error = null;
      const data = dataOf(action.payload) as menusListItemType[] | null;
      const meta = metaOf(action.payload);
      state.menus = data ?? [];
      state.menusTotal = meta?.total ?? 0;
      state.menusPage = meta?.page ?? 1;
      state.menusLimit = meta?.limit ?? 20;
    });
    builder.addCase(getMenus.rejected, (state, action) => {
      if (action.meta.requestId !== state.latestGetMenusRequestId) return;
      setRejected(state, action);
    });

    builder.addCase(deleteMenu.pending, setPending);
    builder.addCase(deleteMenu.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      // DELETE returns messageOnly (data: null) — drop the id locally.
      state.menus = state.menus.filter((m) => m.id !== action.meta.arg);
      state.menusTotal = Math.max(0, state.menusTotal - 1);
      state.menu = null;
    });
    builder.addCase(deleteMenu.rejected, (state, action) =>
      setRejected(state, action)
    );

    // The translation writes no menu state and no error: it only answers the
    // field that asked for it, and its own flag is what the button waits on.
    builder.addCase(translateMenuText.pending, (state) => {
      state.translatePending = true;
    });
    builder.addCase(translateMenuText.fulfilled, (state) => {
      state.translatePending = false;
    });
    builder.addCase(translateMenuText.rejected, (state) => {
      state.translatePending = false;
    });

    // The whole-menu pass shares `translatePending` with the per-field
    // button — both spend the same upstream quota, so neither should run
    // while the other is in flight. Fulfilled carries the refreshed tree,
    // which is stored like any other menu-returning mutation (setFullMenu),
    // so the category list and every open form stay in step without a
    // refetch. A failure is reported by the caller, not by writing `error`.
    builder.addCase(translateMenu.pending, (state) => {
      state.translatePending = true;
    });
    builder.addCase(translateMenu.fulfilled, (state, action) => {
      state.translatePending = false;
      const summary = dataOf(action.payload) as MenuTranslateMenuSummary | null;
      const refreshed = summary?.menu;
      if (
        refreshed &&
        typeof refreshed === "object" &&
        "id" in refreshed &&
        Array.isArray(refreshed.categories)
      ) {
        state.menu = refreshed;
        state.menuCache = writeMenuCache<menuType>(
          state.menuCache as PublicMenuCache<menuType>,
          refreshed
        );
      }
    });
    builder.addCase(translateMenu.rejected, (state) => {
      state.translatePending = false;
    });
  },
});

export const { clearMenu } = menuSlice.actions;
export default menuSlice.reducer;
