import { beforeEach, afterEach, describe, it, expect } from "vitest";
import {
  MAX_STORED_ORDERS,
  listOrders,
  removeOrder,
  saveOrder,
} from "./order-store";

/**
 * No-token history (#130).
 *
 * The public `cancelToken` must never reach `localStorage`: `saveOrder`
 * persists display metadata only, and `listOrders` strips a legacy token left
 * from before the change. Pure helpers only.
 */

function memoryStorage(initial: Record<string, string> = {}) {
  let store: Record<string, string> = { ...initial };
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
    raw: () => store,
  };
}

let storage = memoryStorage();

beforeEach(() => {
  storage = memoryStorage();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: storage,
  };
});

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

function order(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    orderNumber: `A-${id}`,
    slug: "menu",
    lang: "fa",
    total: 100,
    createdAt: new Date().toISOString(),
    theme: "classic",
    ...extra,
  } as Parameters<typeof saveOrder>[0];
}

describe("no-token order history (#130)", () => {
  it("never writes a cancelToken to storage", () => {
    saveOrder(
      order("1", { cancelToken: "secret-should-never-persist" })
    );

    const raw = storage.raw()["avyd:orders"] ?? "";
    expect(raw).not.toContain("cancelToken");
    expect(raw).not.toContain("secret-should-never-persist");

    const [stored] = listOrders();
    expect(stored).not.toHaveProperty("cancelToken");
    expect(stored.id).toBe("1");
  });

  it("strips a legacy token on read", () => {
    storage.setItem(
      "avyd:orders",
      JSON.stringify([
        {
          id: "legacy",
          orderNumber: "A-1",
          cancelToken: "old-secret",
          slug: "menu",
          lang: "fa",
          total: 50,
          createdAt: new Date().toISOString(),
          theme: "classic",
        },
      ])
    );

    const [stored] = listOrders();
    expect(stored.id).toBe("legacy");
    expect(stored).not.toHaveProperty("cancelToken");
  });

  it("keeps forgetting and capping working without the token", () => {
    for (let i = 0; i < MAX_STORED_ORDERS + 5; i++) {
      saveOrder(order(String(i)));
    }
    expect(listOrders()).toHaveLength(MAX_STORED_ORDERS);

    const first = listOrders()[0];
    removeOrder(first.id);
    expect(listOrders().map((o) => o.id)).not.toContain(first.id);
  });
});
