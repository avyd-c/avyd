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
      customerName: "علی",
      paymentMethod: "cash",
      cashRegisterId: "reg-ignored",
    });
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({
      menuId: "menu-1",
      type: "dine_in",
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
      customerName: "علی",
      paymentMethod: "credit",
    });
    expect(employee.error).toBe("برای فروش اعتباری شماره تلفن الزامی است.");

    const owner = buildManualOrderBody({
      isEmployee: false,
      menuId: "menu-1",
      items: LINES,
      type: "dine_in",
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
      customerName: "مشتری حضوری",
    });
    expect(bare.error).toBeUndefined();
    expect(bare.body).not.toHaveProperty("cashRegisterId");
    expect(bare.body).not.toHaveProperty("paymentMethod");
  });

  it("rejects an empty cart and a blank customer name", () => {
    expect(
      buildManualOrderBody({
        isEmployee: false,
        items: [],
        type: "dine_in",
        customerName: "علی",
      }).error
    ).toBe("سبد خالی است — حداقل یک آیتم اضافه کن.");
    expect(
      buildManualOrderBody({
        isEmployee: false,
        items: LINES,
        type: "dine_in",
        customerName: "   ",
      }).error
    ).toBe("نام مشتری الزامی است.");
  });

  it("omits blank optionals instead of sending empty strings", () => {
    const res = buildManualOrderBody({
      isEmployee: false,
      items: LINES,
      type: "dine_in",
      customerName: "علی",
      table: "   ",
      notes: "",
      cashRegisterId: "  ",
    });
    expect(res.error).toBeUndefined();
    expect(res.body).not.toHaveProperty("table");
    expect(res.body).not.toHaveProperty("notes");
    expect(res.body).not.toHaveProperty("cashRegisterId");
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
      customerName: "مشتری حضوری",
      customerPhone: "09123456789",
      notes: "بدون یخ",
      paymentMethod: "cash",
    });
    expect(res.body).not.toHaveProperty("cashRegisterId");
    expect(Object.keys(res.body!).sort()).toEqual(
      [
        "customerName",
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

  it("keeps the owner draft unchanged: no payment method, no register", () => {
    const res = buildModalManualOrderBody(
      { ...draft, paymentMethod: undefined },
      false
    );
    expect(res.error).toBeUndefined();
    expect(res.body).toMatchObject({
      menuId: "menu-1",
      customerName: "مشتری حضوری",
      customerPhone: "09123456789",
    });
    expect(res.body).not.toHaveProperty("paymentMethod");
    expect(res.body).not.toHaveProperty("cashRegisterId");
  });
});
