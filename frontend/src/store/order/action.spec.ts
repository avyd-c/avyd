import { describe, it, expect } from "vitest";
import { buildManualOrderBody, buildModalManualOrderBody } from "./action";

/**
 * Cash-contract body pins for `POST /order/create`.
 * Employee calls never carry `cashRegisterId` (server-resolved, 400 without
 * an open shift); owner calls carry it only when picked. `credit` always
 * needs a phone. Blanks are omitted, never sent as `""` (whitelist 400).
 */

const LINES = [{ menuItemId: "item-1", qty: 2 }];

describe("buildManualOrderBody", () => {
  it("builds an employee body with paymentMethod and no cashRegisterId", () => {
    const res = buildManualOrderBody({
      isEmployee: true,
      menuId: "menu-1",
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "علی",
      paymentMethod: "cash",
      cashRegisterId: "reg-ignored",
    });
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({
      menuId: "menu-1",
      type: "dine_in",
      table: "T1",
      customerName: "علی",
      paymentMethod: "cash",
    });
    expect(res.body).not.toHaveProperty("cashRegisterId");
  });

  it("rejects an employee body without paymentMethod", () => {
    const res = buildManualOrderBody({
      isEmployee: true,
      menuId: "menu-1",
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "علی",
    });
    expect(res.body).toBeUndefined();
    expect(res.error).toBe("روش پرداخت را انتخاب کن.");
  });

  it("rejects credit without a phone for both roles", () => {
    const employee = buildManualOrderBody({
      isEmployee: true,
      menuId: "menu-1",
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "علی",
      paymentMethod: "credit",
    });
    expect(employee.error).toBe("برای فروش اعتباری شماره تلفن الزامی است.");

    const owner = buildManualOrderBody({
      isEmployee: false,
      menuId: "menu-1",
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "علی",
      paymentMethod: "credit",
      customerPhone: "   ",
    });
    expect(owner.error).toBe("برای فروش اعتباری شماره تلفن الزامی است.");
  });

  it("builds an owner body with the picked register and optional payment", () => {
    const withBoth = buildManualOrderBody({
      isEmployee: false,
      menuId: "menu-1",
      items: LINES,
      type: "takeaway",
      customerName: "  سارا  ",
      customerPhone: "09123456789",
      cashRegisterId: "reg-1",
      paymentMethod: "card",
    });
    expect(withBoth.error).toBeUndefined();
    expect(withBoth.body).toMatchObject({
      customerName: "سارا",
      customerPhone: "09123456789",
      cashRegisterId: "reg-1",
      paymentMethod: "card",
    });

    const bare = buildManualOrderBody({
      isEmployee: false,
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "مشتری حضوری",
    });
    expect(bare.error).toBeUndefined();
    expect(bare.body).not.toHaveProperty("cashRegisterId");
    expect(bare.body).not.toHaveProperty("paymentMethod");
  });

  it("rejects an empty cart", () => {
    expect(
      buildManualOrderBody({
        isEmployee: false,
        items: [],
        type: "dine_in",
        table: "T1",
        customerName: "علی",
      }).error
    ).toBe("سبد خالی است — حداقل یک آیتم اضافه کن.");
  });

  it("accepts a missing or blank customer name and omits it from the body", () => {
    for (const customerName of [undefined, "", "   "]) {
      const res = buildManualOrderBody({
        isEmployee: false,
        items: LINES,
        type: "dine_in",
        table: "T1",
        customerName,
      });
      expect(res.error).toBeUndefined();
      expect(res.body).toBeDefined();
      expect(res.body).not.toHaveProperty("customerName");
    }
  });

  it("omits blank optionals instead of sending empty strings", () => {
    const res = buildManualOrderBody({
      isEmployee: false,
      items: LINES,
      type: "takeaway",
      table: "   ",
      customerName: "علی",
      notes: "",
      cashRegisterId: "  ",
    });
    expect(res.error).toBeUndefined();
    expect(res.body).not.toHaveProperty("table");
    expect(res.body).not.toHaveProperty("notes");
    expect(res.body).not.toHaveProperty("cashRegisterId");
  });

  /**
   * #197 — the promo code is optional and the server owns the discount math.
   * The builder only trims it onto the wire; a blank code is omitted so the
   * strict DTO pipe never sees `""`.
   */
  it("puts a trimmed promo code on the wire and omits a blank one", () => {
    const withCode = buildManualOrderBody({
      isEmployee: false,
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "علی",
      discountCode: "  AVID10  ",
    });
    expect(withCode.error).toBeUndefined();
    expect(withCode.body?.discountCode).toBe("AVID10");

    for (const blank of ["", "   ", undefined]) {
      const res = buildManualOrderBody({
        isEmployee: false,
        items: LINES,
        type: "dine_in",
      table: "T1",
        customerName: "علی",
        discountCode: blank,
      });
      expect(res.error).toBeUndefined();
      expect(res.body).not.toHaveProperty("discountCode");
    }
  });

  // POS (cashier) surface: the promo code travels next to the payment fields.
  it("forwards a cashier promo code alongside the POS payment fields (#197)", () => {
    const res = buildManualOrderBody({
      isEmployee: true,
      menuId: "menu-1",
      items: LINES,
      type: "dine_in",
      table: "T1",
      customerName: "علی",
      paymentMethod: "cash",
      discountCode: "  AVID10  ",
    });
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({
      paymentMethod: "cash",
      discountCode: "AVID10",
    });
  });

  /**
   * #32 — POS and the manual-order modal used to build lines as
   * `{ menuItemId, qty }` only, so any item with a required option group was
   * answered 400 `order.required_option_missing`. The line now carries the
   * picks in the DTO's own `selections` shape, and the builder enforces the
   * backend's rules when it knows the item's groups.
   */
  it("puts a line's selections on the wire, normalized and optional", () => {
    const res = buildManualOrderBody({
      isEmployee: false,
      items: [
        {
          menuItemId: " item-1 ",
          qty: 2,
          optionGroups: [
            {
              name: "شیر",
              required: true,
              options: [
                { name: "معمولی", priceDelta: 0 },
                { name: "بادام", priceDelta: 15000 },
              ],
            },
          ],
          selections: [{ groupName: " شیر ", optionName: " بادام " }],
        },
        { menuItemId: "item-2", qty: 1 },
      ],
      type: "dine_in",
      table: "T1",
      customerName: "علی",
    });
    expect(res.error).toBeUndefined();
    expect(res.body?.items).toEqual([
      {
        menuItemId: "item-1",
        qty: 2,
        selections: [{ groupName: "شیر", optionName: "بادام" }],
      },
      { menuItemId: "item-2", qty: 1 },
    ]);
    expect(res.body?.items[1]).not.toHaveProperty("selections");
  });

  it("rejects a required group that has no pick before any request", () => {
    const res = buildManualOrderBody({
      isEmployee: false,
      items: [
        {
          menuItemId: "item-1",
          qty: 1,
          optionGroups: [
            {
              name: "شیر",
              required: true,
              options: [{ name: "معمولی", priceDelta: 0 }],
            },
          ],
        },
      ],
      type: "dine_in",
      table: "T1",
      customerName: "علی",
    });
    expect(res.body).toBeUndefined();
    expect(res.error).toBe("انتخاب «شیر» الزامی است.");
  });

  it("keeps optional groups optional and rejects picks on a group-less item", () => {
    const optional = buildManualOrderBody({
      isEmployee: false,
      items: [
        {
          menuItemId: "item-1",
          qty: 1,
          optionGroups: [
            {
              name: "اندازه",
              required: false,
              options: [{ name: "بزرگ", priceDelta: 0 }],
            },
          ],
        },
      ],
      type: "dine_in",
      table: "T1",
      customerName: "علی",
    });
    expect(optional.error).toBeUndefined();
    // Optional group unpicked: the line goes out without a `selections` key.
    expect(optional.body?.items[0]).toEqual({ menuItemId: "item-1", qty: 1 });

    const unknown = buildManualOrderBody({
      isEmployee: false,
      items: [
        {
          menuItemId: "item-1",
          qty: 1,
          optionGroups: [],
          selections: [{ groupName: "شیر", optionName: "معمولی" }],
        },
      ],
      type: "dine_in",
      table: "T1",
      customerName: "علی",
    });
    expect(unknown.body).toBeUndefined();
    expect(unknown.error).toBe("گزینهٔ انتخاب‌شده معتبر نیست.");

    // Groups unknown: the structural cap still applies before the request.
    const tooMany = buildManualOrderBody({
      isEmployee: false,
      items: [
        {
          menuItemId: "item-1",
          qty: 1,
          selections: Array.from({ length: 11 }, (_, i) => ({
            groupName: `گروه ${i}`,
            optionName: "گزینه",
          })),
        },
      ],
      type: "dine_in",
      table: "T1",
      customerName: "علی",
    });
    expect(tooMany.body).toBeUndefined();
    expect(tooMany.error).toBe("حداکثر ۱۰ گزینه برای هر آیتم مجاز است.");
  });
});

/**
 * #31 — ManualOrderModal used to post its draft raw, so an employee's body
 * carried neither `isEmployee` nor `paymentMethod` and the cashier service
 * answered 400 `order.payment_required`. These pin the modal's pure mapping:
 * the role decides the contract, and the body contains only DTO fields.
 */
describe("buildModalManualOrderBody (#31)", () => {
  const draft = {
    menuId: "menu-1",
    items: LINES,
    type: "dine_in",
    table: "  12  ",
    customerName: "  ",
    customerPhone: " 09123456789 ",
    notes: "  بدون یخ  ",
    paymentMethod: "cash",
  };

  it("maps an employee draft to an accepted cashier body with no register", () => {
    const res = buildModalManualOrderBody(draft, true);
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({
      menuId: "menu-1",
      type: "dine_in",
      table: "12",
      customerPhone: "09123456789",
      notes: "بدون یخ",
      paymentMethod: "cash",
    });
    expect(res.body).not.toHaveProperty("customerName");
    expect(res.body).not.toHaveProperty("cashRegisterId");
    expect(Object.keys(res.body!).sort()).toEqual(
      [
        "customerPhone",
        "items",
        "menuId",
        "notes",
        "paymentMethod",
        "table",
        "type",
      ].sort()
    );
  });

  it("rejects an employee draft with no payment method before any request", () => {
    const res = buildModalManualOrderBody({ ...draft, paymentMethod: "" }, true);
    expect(res.body).toBeUndefined();
    expect(res.error).toBe("روش پرداخت را انتخاب کن.");
  });

  it("rejects an unknown payment method before any request", () => {
    const res = buildModalManualOrderBody(
      { ...draft, paymentMethod: "paypal" },
      true
    );
    expect(res.body).toBeUndefined();
    expect(res.error).toBe("روش پرداخت نامعتبر است.");
  });

  it("rejects an employee credit draft without a phone", () => {
    const res = buildModalManualOrderBody(
      { ...draft, paymentMethod: "credit", customerPhone: "  " },
      true
    );
    expect(res.body).toBeUndefined();
    expect(res.error).toBe("برای فروش اعتباری شماره تلفن الزامی است.");
  });

  it("rejects a dine-in draft with a blank table before any request (#466)", () => {
    const res = buildModalManualOrderBody({ ...draft, table: "   " }, true);
    expect(res.body).toBeUndefined();
    expect(res.error).toBe("برای سفارش حضوری شماره میز الزامی است.");
  });

  it("keeps a takeaway draft without a table (#466)", () => {
    const res = buildModalManualOrderBody(
      { ...draft, type: "takeaway", table: "" },
      true
    );
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({ type: "takeaway" });
  });

  it("keeps the owner draft unchanged: no payment method, no register", () => {
    const res = buildModalManualOrderBody(
      { ...draft, paymentMethod: undefined },
      false
    );
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({
      menuId: "menu-1",
      customerPhone: "09123456789",
    });
    expect(res.body).not.toHaveProperty("customerName");
    expect(res.body).not.toHaveProperty("paymentMethod");
    expect(res.body).not.toHaveProperty("cashRegisterId");
  });

  it("carries a line's selections and groups through the modal mapping", () => {
    const res = buildModalManualOrderBody(
      {
        ...draft,
        items: [
          {
            menuItemId: "item-1",
            qty: 1,
            optionGroups: [
              {
                name: "شیر",
                required: true,
                options: [{ name: "بادام", priceDelta: 0 }],
              },
            ],
            selections: [{ groupName: "شیر", optionName: "بادام" }],
          },
        ],
      },
      false
    );
    expect(res.error).toBeUndefined();
    expect(res.body?.items).toEqual([
      {
        menuItemId: "item-1",
        qty: 1,
        selections: [{ groupName: "شیر", optionName: "بادام" }],
      },
    ]);
  });

  it("carries the promo code from the modal draft, trimmed (#197)", () => {
    const res = buildModalManualOrderBody(
      { ...draft, discountCode: "  AVID10  " },
      false
    );
    expect(res.error).toBeUndefined();
    expect(res.body?.discountCode).toBe("AVID10");

    const blank = buildModalManualOrderBody(
      { ...draft, discountCode: "   " },
      false
    );
    expect(blank.body).not.toHaveProperty("discountCode");
  });
});

/**
 * #309 - the tip is the only money field the client sends. The builder
 * validates it (the server's 0..1,000,000,000 whole-rial rule) and omits a
 * blank/zero one, so an untouched form sends exactly what it sent before.
 */
describe("buildManualOrderBody tip (#309)", () => {
  const base = {
    isEmployee: false,
    items: LINES,
    type: "dine_in",
      table: "T1",
    customerName: "علی",
  };

  it("sends a positive tip and omits a blank or zero one", () => {
    expect(buildManualOrderBody({ ...base, tip: "۱۵۰۰" }).body?.tip).toBe(1500);
    expect(buildManualOrderBody({ ...base, tip: 2500 }).body?.tip).toBe(2500);
    for (const blank of ["", "   ", "0", 0, undefined]) {
      const res = buildManualOrderBody({ ...base, tip: blank });
      expect(res.error).toBeUndefined();
      expect(res.body).not.toHaveProperty("tip");
    }
  });

  it("rejects a negative, fractional or over-cap tip with its own message", () => {
    for (const bad of ["-1", "1.5", "1000000001"]) {
      const res = buildManualOrderBody({ ...base, tip: bad });
      expect(res.body).toBeUndefined();
      expect(res.error).toContain("انعام");
    }
  });
});

/**
 * #323 - points redemption is forwarded as POINTS only, on the staff order
 * wire. The public checkout body has no such field (the customer identity is
 * not verified there; deferred to #324), so this builder is the only place
 * points can enter a request. The server prices them from the tenant value
 * and debits the ledger; the client never computes a money amount.
 */
describe("buildManualOrderBody pointsToRedeem (#323)", () => {
  const base = {
    isEmployee: false,
    items: LINES,
    type: "dine_in",
      table: "T1",
    customerName: "علی",
  };

  it("forwards a positive integer, as a number or a numeric string", () => {
    expect(
      buildManualOrderBody({ ...base, pointsToRedeem: 500 }).body
    ).toMatchObject({ pointsToRedeem: 500 });
    expect(
      buildManualOrderBody({ ...base, pointsToRedeem: " 250 " }).body
    ).toMatchObject({ pointsToRedeem: 250 });
  });

  it("omits a blank or zero count, like the other optionals", () => {
    for (const blank of ["", "   ", "0", 0, undefined]) {
      const res = buildManualOrderBody({ ...base, pointsToRedeem: blank });
      expect(res.error).toBeUndefined();
      expect(res.body).not.toHaveProperty("pointsToRedeem");
    }
  });

  it("rejects a negative, fractional, non-numeric or over-cap count with its own message", () => {
    for (const bad of [-1, 1.5, "abc", 2147483648]) {
      const res = buildManualOrderBody({ ...base, pointsToRedeem: bad });
      expect(res.body).toBeUndefined();
      expect(res.error).toContain("امتیاز");
    }
  });

  it("never sends a client-computed money amount", () => {
    const res = buildManualOrderBody({ ...base, pointsToRedeem: 500 });
    expect(res.body).not.toHaveProperty("discount");
    expect(res.body).not.toHaveProperty("total");
  });
});
