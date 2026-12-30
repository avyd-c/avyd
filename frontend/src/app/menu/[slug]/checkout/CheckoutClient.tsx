"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import type { menuType } from "@/store/menu/menuSlice";
import { normalizeMenuTheme } from "@/features/menu/themes";
import { useCart, lineKey } from "@/features/order/cart";
import { readCustomer, saveCustomer } from "@/features/order/customer-store";
import {
  createCheckoutSchema,
  type CheckoutValues,
} from "@/features/order/schemas";
import {
  orderTypeLabelFor,
  type OrderTypeCode,
} from "@/features/order/constants";
import { checkoutTypesFor } from "@/features/order/checkout-types";
import {
  formatString,
  matchOptionOrderError,
  type PublicStrings,
} from "@/features/i18n/public-strings";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { OrderThemeShell, orderThemeTokens } from "@/features/order/theme";
import { saveOrder } from "@/features/order/order-store";
import { storeLastMenuSlug } from "@/features/menu/last-menu-store";
import {
  parseTip,
  receiptLines,
  type ReceiptLineKey,
} from "@/features/order/payment";
import { createPublicOrder } from "@/store/order/action";
import { useAppDispatch } from "@/store/hooks";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { formatNumberFor, formatPriceFor, normalizeDigits } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

/**
 * The order types the business allows, labelled in the visitor's language.
 *
 * A function rather than a module-level array because the labels move with
 * `lang` and the list moves with the menu's business config (#205) — a constant
 * array is exactly the kind of thing that silently stays Persian or offers a
 * type the owner disabled.
 */
function typeOptions(lang: string, types: readonly OrderTypeCode[]) {
  return types.map((value) => ({
    value,
    label: orderTypeLabelFor(lang, value),
  }));
}

/**
 * The public label of one receipt row. `paidAmount` / `remaining` are
 * dashboard-only lines: the checkout confirmation never sends their inputs,
 * so `receiptLines` cannot return them here.
 */
function publicReceiptLabel(s: PublicStrings, key: ReceiptLineKey): string {
  switch (key) {
    case "subtotal":
      return s.checkout_subtotal;
    case "discount":
      return s.checkout_discount;
    case "serviceCharge":
      return s.checkout_service_charge;
    case "tax":
      return s.checkout_tax;
    case "tip":
      return s.checkout_tip;
    case "total":
      return s.checkout_total;
    default:
      return "";
  }
}

/**
 * Interactive checkout form. The menu (and its theme) arrives as a prop from
 * the server component (`/menu/[slug]/checkout/page.tsx`), which already
 * fetched it — this component never fetches the menu itself, so the themed
 * shell paints on first paint with no loading flash.
 *
 * Strings, `lang` and `dir` come from `PublicStringsProvider` (mounted by the
 * page around this component), never from `publicStrings()` directly and never
 * from a hardcoded `dir`.
 */
export default function CheckoutClient({
  menu,
  slug,
  initialTable,
}: {
  menu: menuType;
  slug: string;
  initialTable?: string;
}) {
  const dispatch = useAppDispatch();
  const { lang, dir, strings: s } = usePublicStrings();
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [result, setResult] = useState<{
    id: string;
    orderNumber: string;
    cancelToken: string;
    subtotal?: number;
    discount?: number;
    discountCode?: string;
    serviceCharge?: number;
    tax?: number;
    tip?: number;
    total: number;
  } | null>(null);

  const cart = useCart(slug);

  // #205: only the types this business accepts. An absent business block (an
  // old cached menu) means every type, and an empty result means nothing is
  // orderable — the form is replaced by the notice further down.
  const types = useMemo(() => checkoutTypesFor(menu.business), [menu.business]);

  // Every visible word on this page follows the menu's language, including the
  // validation messages — `s` comes from the provider and is read everywhere
  // below, so no branch can fall back to a hardcoded Persian string.
  const options = useMemo(() => typeOptions(lang, types), [lang, types]);

  // Rebuilt when the language resolves, so a form that was already validated
  // shows the right language's messages on the next keystroke
  // (`mode: "onChange"`), and when the allowed types change.
  const schema = useMemo(() => createCheckoutSchema(s, types), [s, types]);

  const {
    control,
    handleSubmit,
    watch,
    setError,
    setValue,
    formState: { errors },
  } = useForm<CheckoutValues>({
    resolver: zodResolver(schema),
    mode: "onChange",
    defaultValues: {
      type: types[0] ?? "dine_in",
      table: initialTable ?? "",
      customerName: "",
      customerPhone: "",
      notes: "",
      discountCode: "",
      tip: "",
    },
  });

  const orderType = watch("type");

  // Prefill once per menu mount. `localStorage` cannot be read during render,
  // and it must not overwrite whatever the customer has already typed.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current) return;
    prefilled.current = true;
    const known = readCustomer();
    if (known.name) setValue("customerName", known.name);
    if (known.phone) setValue("customerPhone", known.phone);
  }, [setValue]);

  // Keep the persisted language in sync for the tracking pages.
  useEffect(() => {
    try {
      window.localStorage.setItem(`avyd:menu-lang:${slug}`, lang);
    } catch {
      // Storage unavailable — language still applies to the current page.
    }
  }, [slug, lang]);

  // Remember the menu a checkout belongs to so `/orders` can link back to it.
  useEffect(() => {
    storeLastMenuSlug(slug);
  }, [slug]);

  // The checkout follows the menu it belongs to.
  const theme = normalizeMenuTheme(menu.theme);
  const tokens = orderThemeTokens(theme);

  const submit = handleSubmit(async (values) => {
    if (cart.count === 0) {
      notifyError(s.cart_empty_toast);
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await dispatch(
        createPublicOrder({
          slug,
          body: {
            // Picks travel verbatim per line — `{groupName, optionName}` only,
            // never money: the server resolves each priceDelta and reprices.
            // Lines without picks omit the key, exactly like a legacy cart.
            items: cart.lines.map((l) => ({
              menuItemId: l.menuItemId,
              qty: l.qty,
              ...((l.selections ?? []).length > 0
                ? {
                    selections: (l.selections ?? []).map((sel) => ({
                      groupName: sel.groupName,
                      optionName: sel.optionName,
                    })),
                  }
                : {}),
            })),
            type: values.type,
            // #205: a QR-prefilled table belongs to dine-in; delivery carries
            // none, even when the visitor switched away from the table field.
            table:
              values.type === "delivery"
                ? undefined
                : values.table?.trim() || undefined,
            customerName: values.customerName?.trim() || undefined,
            customerPhone: values.customerPhone?.trim() || undefined,
            notes: values.notes?.trim() || undefined,
            // #197: the promo code is optional and never sent blank.
            discountCode: values.discountCode?.trim() || undefined,
            // #309: the only money field the client sends. Blank or zero is
            // omitted; the server computes service charge and tax itself.
            tip: parseTip(values.tip).tip,
            lang,
            source: "qr",
          },
        })
      ).unwrap();
      const data = (
        res as {
          data?: {
            id: string;
            orderNumber: string;
            cancelToken: string;
            subtotal?: number;
            discount?: number;
            discountCode?: string;
            serviceCharge?: number;
            tax?: number;
            tip?: number;
            total: number;
          };
        }
      )?.data;
      if (!data) {
        notifyError(s.checkout_failed_toast);
        return;
      }
      // The `cancelToken` is returned exactly once, by this response, so it
      // stays in memory only (`result` + track URL): it is never persisted to
      // `localStorage` (#130). `total` is the server's, not the cart estimate —
      // the backend recomputes prices from its own catalogue.
      saveOrder({
        id: data.id,
        orderNumber: data.orderNumber,
        slug,
        lang,
        total: data.total,
        createdAt: new Date().toISOString(),
        theme: normalizeMenuTheme(menu?.theme),
      });
      // Remember the customer so the next checkout on this browser starts filled.
      saveCustomer({
        name: values.customerName,
        phone: values.customerPhone,
      });
      setResult(data);
      cart.clear();
      notifySuccess((res as { message?: string })?.message, s.checkout_success_toast);
    } catch (err) {
      applyFieldErrors(err, { setError });
      // The two option-validation 400s arrive with a translated server
      // message, so `matchOptionOrderError` recognises the wire text and the
      // visitor sees the message in the menu's own language.
      const optionError = matchOptionOrderError(err);
      if (optionError === "order.required_option_missing") {
        notifyError(s.checkout_required_option_missing);
      } else if (optionError === "order.invalid_option_selection") {
        notifyError(s.checkout_invalid_option_selection);
      } else {
        notifyError(err, s.checkout_failed_toast);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  });

  const trackHref = useMemo(
    () =>
      result
        ? `/order/track/${result.id}?token=${encodeURIComponent(
            result.cancelToken
          )}`
        : "",
    [result]
  );

  if (result) {
    return (
      <OrderThemeShell theme={theme}>
        <div
          dir={dir}
          className="min-h-dvh flex items-center justify-center p-4"
        >
          <div
            className={`w-full max-w-md rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-lg p-8 text-center space-y-5`}
          >
            <span
              className={`w-16 h-16 rounded-full ${tokens.field} ${tokens.success} flex items-center justify-center mx-auto`}
            >
              <CheckCircle2 size={32} />
            </span>
            <h1 className={`text-xl font-bold ${tokens.heading}`}>
              {s.checkout_success_title}
            </h1>
            <p className={`text-sm ${tokens.muted}`}>{s.checkout_success_body}</p>
            <p
              dir="ltr"
              className={`text-3xl font-extrabold ${tokens.accent} tracking-wider`}
            >
              {result.orderNumber}
            </p>
            {/*
              Money comes only from the server's response (#197): the checkout
              never computes a discount or a total itself.
            */}
            <div
              className={`rounded-xl ${tokens.field} border ${tokens.fieldBorder} p-3 space-y-1 text-sm`}
            >
              {/*
                #309/#312: the receipt is the server's breakdown, never a
                client recomputation. Rows the order does not carry (no
                service charge, no tip) are simply absent.
              */}
              {receiptLines({
                subtotal: result.subtotal,
                discount: result.discount,
                serviceCharge: result.serviceCharge,
                tax: result.tax,
                tip: result.tip,
                total: result.total,
              }).map((line) => (
                <div
                  key={line.key}
                  className="flex items-center justify-between gap-2"
                >
                  <span className={tokens.muted}>
                    {publicReceiptLabel(s, line.key)}
                  </span>
                  <span
                    className={`${
                      line.key === "total"
                        ? "font-bold"
                        : "font-semibold"
                    } ${
                      line.tone === "discount"
                        ? tokens.success
                        : line.tone === "total"
                          ? tokens.accent
                          : tokens.text
                    }`}
                  >
                    {formatPriceFor(lang, line.amount)}
                  </span>
                </div>
              ))}
              {result.discountCode && (
                <p className={`text-xs ${tokens.muted}`}>
                  {s.checkout_discount_code}:{" "}
                  <span dir="ltr" className="font-medium">
                    {result.discountCode}
                  </span>
                </p>
              )}
            </div>
            {/*
              The tracking token is a credential, not something a customer needs
              to read: it is already saved in this browser, so it is folded away
              behind a disclosure instead of being printed under the order
              number.
            */}
            <details
              className={`rounded-xl ${tokens.field} border ${tokens.fieldBorder} p-3 text-xs ${tokens.muted}`}
            >
              <summary className="cursor-pointer">
                {s.checkout_tracking_token}
              </summary>
              <p dir="ltr" className="font-mono break-all mt-2">
                {result.cancelToken}
              </p>
            </details>
            <div className="flex flex-col gap-2">
              <Link
                href={trackHref}
                className={`inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl ${tokens.accentSolid} text-sm transition`}
              >
                {s.track_order}
              </Link>
              <Link
                href="/orders"
                className={`inline-flex items-center justify-center px-5 py-2 rounded-xl ${tokens.page} ${tokens.accent} border ${tokens.fieldBorder} text-sm hover:opacity-90 transition`}
              >
                {s.orders_my}
              </Link>
              <Link
                href={`/menu/${encodeURIComponent(slug)}`}
                className={`inline-flex items-center justify-center px-5 py-2 rounded-xl ${tokens.page} ${tokens.text} border ${tokens.fieldBorder} text-sm hover:opacity-90 transition`}
              >
                {s.common_back_to_menu}
              </Link>
            </div>
          </div>
        </div>
      </OrderThemeShell>
    );
  }

  return (
    <OrderThemeShell theme={theme}>
      <div
        dir={dir}
        className="min-h-dvh pb-10 max-w-3xl mx-auto px-4 pt-8 space-y-6"
      >
        <header className="text-center space-y-2">
          <h1 className={`text-2xl font-extrabold ${tokens.heading}`}>
            {s.checkout_title}
          </h1>
          <p className={`text-sm ${tokens.muted}`}>{menu.name}</p>
        </header>

        <section
          className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-3`}
        >
          <h2
            className={`text-lg font-bold ${tokens.heading} flex items-center gap-2`}
          >
            <ShoppingCart size={18} className={tokens.accent} />
            {s.checkout_cart_title}
          </h2>
          {cart.lines.length === 0 ? (
            <p className={`text-sm ${tokens.muted} py-4 text-center`}>
              {s.cart_empty_short}
            </p>
          ) : (
            <ul className={`divide-y ${tokens.divider}`}>
              {cart.lines.map((line) => (
                <li
                  key={lineKey(line.menuItemId, line.selections)}
                  className="py-3 flex items-center justify-between gap-3 flex-wrap"
                >
                  <span className="flex-1 min-w-0">
                    <span className={`block text-sm ${tokens.text} truncate`}>
                      {line.name}
                    </span>
                    {(line.selections ?? []).length > 0 && (
                      <span className={`block text-xs ${tokens.muted} truncate`}>
                        {(line.selections ?? [])
                          .map((sel) =>
                            formatString(s.cart_selection_line, {
                              group: sel.groupName,
                              option: sel.optionName,
                            })
                          )
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                  <span
                    className={`text-sm font-bold ${tokens.accent} whitespace-nowrap`}
                  >
                    {formatPriceFor(lang, line.qty * line.unitPrice)}
                  </span>
                  <span className="flex items-center gap-1 shrink-0 flex-wrap">
                    <button
                      type="button"
                      aria-label={s.cart_increase_qty}
                      onClick={() =>
                        cart.setQty(line.menuItemId, line.qty + 1, line.selections)
                      }
                      className={`w-9 h-9 grid place-items-center rounded-lg ${tokens.page} hover:opacity-80 transition cursor-pointer shrink-0`}
                    >
                      <Plus size={14} />
                    </button>
                    <span className="min-w-6 text-center text-sm font-bold">
                      {formatNumberFor(lang, line.qty)}
                    </span>
                    <button
                      type="button"
                      aria-label={s.cart_decrease_qty}
                      onClick={() =>
                        cart.setQty(line.menuItemId, line.qty - 1, line.selections)
                      }
                      className={`w-9 h-9 grid place-items-center rounded-lg ${tokens.page} hover:opacity-80 transition cursor-pointer shrink-0`}
                    >
                      <Minus size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={s.cart_remove}
                      onClick={() => cart.remove(line.menuItemId, line.selections)}
                      className={`w-9 h-9 grid place-items-center rounded-lg ${tokens.error} hover:opacity-80 transition cursor-pointer shrink-0`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div
            className={`flex items-center justify-between gap-3 flex-wrap pt-3 border-t ${tokens.surfaceBorder}`}
          >
            <span className={`text-sm font-medium ${tokens.text}`}>
              {s.checkout_subtotal}
            </span>
            <span className={`text-xl font-bold ${tokens.accent}`}>
              {formatPriceFor(lang, cart.subtotal)}
            </span>
          </div>
        </section>

        {types.length === 0 ? (
          // #205: the business disabled every order type the checkout knows.
          // No form is rendered rather than a form whose every choice the
          // server would reject with `order.ordering_method_disabled`.
          <section
            className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-3 text-center`}
          >
            <p className={`text-sm ${tokens.muted}`}>
              {s.menu_ordering_disabled}
            </p>
            <Link
              href={`/menu/${encodeURIComponent(slug)}`}
              className={`inline-flex items-center justify-center px-5 py-2 rounded-xl ${tokens.page} ${tokens.text} border ${tokens.fieldBorder} text-sm hover:opacity-90 transition`}
            >
              {s.common_back_to_menu}
            </Link>
          </section>
        ) : (
        <form
          onSubmit={submit}
          className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-4`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SelectInput
              control={control}
              name="type"
              label={s.checkout_order_type}
              requirement="required"
              dir={dir}
              options={options}
              placeholder={s.common_select}
            />
            <InputField
              control={control}
              name="customerName"
              label={s.checkout_name}
              requirement="optional"
              optionalLabel={s.common_optional}
              placeholder={s.checkout_name_placeholder}
            />
          </div>
          {orderType === "dine_in" && (
            <InputField
              control={control}
              name="table"
              label={s.checkout_table}
              requirement="required"
              placeholder={s.checkout_table_placeholder}
            />
          )}
          {/*
            `parseValue` normalises the digits as they are typed: a Persian
            keyboard writes ۰-۹ and an Arabic one ٠-٩, neither of which the
            phone pattern accepts, so without this the field rejected a number
            the customer had entered correctly.

            `optionalLabel` rather than a hand-rolled label: the shared field
            renders its own Persian marker by default, and the customer-facing
            pages pass the dictionary's.
          */}
          <InputField
            control={control}
            id="checkout-phone"
            name="customerPhone"
            label={s.checkout_phone}
            requirement="optional"
            optionalLabel={s.common_optional}
            dir="ltr"
            inputMode="numeric"
            placeholder="09123456789"
            parseValue={(value) => normalizeDigits(value)}
          />
          {/*
            #197: the promo code is optional. It travels only when non-empty;
            the server validates it and returns the discount and total.
          */}
          <InputField
            control={control}
            id="checkout-discount-code"
            name="discountCode"
            label={s.checkout_discount_code}
            requirement="optional"
            optionalLabel={s.common_optional}
            dir="ltr"
            placeholder={s.checkout_discount_code_placeholder}
          />
          {/*
            #309: the tip is optional and the only money field the visitor
            sends; the server adds it to the total it computes.
          */}
          <InputField
            control={control}
            id="checkout-tip"
            name="tip"
            label={s.checkout_tip}
            requirement="optional"
            optionalLabel={s.common_optional}
            dir="ltr"
            inputMode="numeric"
            placeholder={s.checkout_tip_placeholder}
          />
          <div className="flex flex-col space-y-1">
            <label
              htmlFor="checkout-notes"
              className={`text-sm font-medium ${tokens.text}`}
            >
              {s.checkout_notes}
              <span className={`text-xs font-normal ${tokens.faint} ms-1`}>
                {s.common_optional}
              </span>
            </label>
            <textarea
              id="checkout-notes"
              {...control.register("notes")}
              rows={3}
              placeholder={s.checkout_notes_placeholder}
              className={`w-full py-2 px-3 rounded-lg border ${tokens.field} ${tokens.fieldBorder} focus:ring-2 focus:outline-none ${tokens.focusRing} transition`}
            />
            {errors.notes && (
              <p className={`text-sm ${tokens.error}`}>
                {errors.notes.message}
              </p>
            )}
          </div>

          {cart.count === 0 && (
            <p className={`text-xs ${tokens.muted}`}>{s.checkout_empty_hint}</p>
          )}

          <button
            type="submit"
            disabled={submitting || cart.count === 0}
            className={`w-full px-5 py-2.5 rounded-xl ${tokens.accentSolid} text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer`}
          >
            {submitting
              ? s.common_please_wait
              : formatString(s.checkout_submit, {
                  type: orderTypeLabelFor(lang, orderType ?? "dine_in"),
                })}
          </button>
          <Link
            href={`/menu/${encodeURIComponent(slug)}`}
            className={`block text-center text-sm ${tokens.muted} hover:opacity-80 transition`}
          >
            {s.common_back_to_menu}
          </Link>
        </form>
        )}
      </div>
    </OrderThemeShell>
  );
}
