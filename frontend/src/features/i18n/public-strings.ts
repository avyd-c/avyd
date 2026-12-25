/**
 * Every customer-facing string outside the dashboard, in the four menu
 * languages.
 *
 * WHY A HAND-WRITTEN DICTIONARY: the backend already localises menu names and
 * descriptions server-side (`localizeMenu`), but the page *chrome* — search box,
 * category nav, cart bar, checkout form, order tracking, toasts — was Persian on
 * every menu, so an English menu still read as a Persian page with an English
 * menu inside it. This module is the missing half.
 *
 * `fa` IS THE SOURCE OF TRUTH. Every Persian value is the exact wording that was
 * hardcoded before this module existed, copied verbatim — a Persian visitor sees
 * no change. `en` / `ar` / `tr` are real translations of those same strings.
 *
 * Two rules keep the four columns honest:
 *  - every locale is typed as the full `PublicStrings` interface, so a missing
 *    key is a compile error rather than a blank label in production;
 *  - interpolated text never concatenates — it goes through
 *    {@link formatString} with `{name}` placeholders, because word order differs
 *    per language and a Persian-style concatenation reads backwards in English.
 *
 * PURE BY DESIGN: no React, no `window`. `public-strings-context.tsx` is the
 * React seam, and `libs/price.ts` / `features/order/constants.ts` import the
 * helpers from here directly.
 */

export interface PublicStrings {
  // ── menu (the public page, all six themes) ─────────────────────────────
  /** Classic + Garden search box placeholder. */
  menu_search_placeholder: string;
  /** Midnight's shorter search placeholder. */
  menu_search_placeholder_short: string;
  /** Search box `aria-label`. */
  menu_search_aria: string;
  /** Classic + Garden category nav `aria-label`. */
  menu_categories_aria: string;
  /** Midnight category filter row `aria-label`. */
  menu_category_filter_aria: string;
  /** Midnight's "no category selected" tab. */
  menu_all_categories: string;
  /** Nothing matched the search / category filter. */
  menu_no_results: string;
  /** The menu resolved but holds no items at all. */
  menu_empty: string;
  /** Per-category item tally. */
  menu_items_count: string;
  /** Garden hero category tally. */
  menu_categories_count: string;
  /** Banner when the menu has ordering switched off (free plan). */
  menu_ordering_disabled: string;
  /** Badge on an item the restaurant has switched off. */
  menu_unavailable: string;
  /** Midnight hero kicker. */
  menu_digital_menu: string;
  /** Classic footer. */
  menu_footer_classic: string;
  /** Midnight footer. */
  menu_footer_midnight: string;
  /** Garden footer. */
  menu_footer_garden: string;
  /** Ocean footer. */
  menu_footer_ocean: string;
  /** Blossom footer. */
  menu_footer_blossom: string;
  /** Sunset footer. */
  menu_footer_sunset: string;
  /** `document.title` suffix on the public menu page. */
  menu_page_title: string;
  menu_not_found_title: string;
  menu_not_found_body: string;
  menu_error_title: string;
  menu_error_body: string;
  /** Skeleton `aria-label` while the menu is being fetched. */
  menu_loading_label: string;
  /** Offline badge when the last-good cached menu is shown. */
  menu_offline_badge: string;
  /** Heading above the business opening hours (#205). */
  menu_working_hours: string;
  /** Heading above the accepted payment methods (#205). */
  menu_payment_methods: string;
  /** Weekday names for the opening-hours list, Saturday first. */
  day_sat: string;
  day_sun: string;
  day_mon: string;
  day_tue: string;
  day_wed: string;
  day_thu: string;
  day_fri: string;
  /** Payment-method names (#205). */
  payment_cash: string;
  payment_card: string;
  payment_online: string;
  payment_wallet: string;

  // ── cart ───────────────────────────────────────────────────────────────
  /** Stepper's add-to-cart button. */
  cart_add: string;
  cart_increase_qty: string;
  cart_decrease_qty: string;
  /** Checkout row's remove button. */
  cart_remove: string;
  /** Floating cart bar summary. */
  cart_items_count: string;
  cart_clear: string;
  /** Armed state of the two-tap clear button. */
  cart_clear_confirm: string;
  cart_checkout: string;
  cart_open_lines: string;
  cart_close_lines: string;
  /** Post-removal announcement in the reserved strip. */
  cart_removed: string;
  /** Cart bar line's remove button `aria-label`. */
  cart_remove_item: string;
  /** Toast when checkout is attempted with an empty cart. */
  cart_empty_toast: string;
  /** Checkout page's empty-cart state. */
  cart_empty_short: string;

  // ── item options ─────────────────────────────────────────────────────
  /** Badge marking a required option group on a menu item. */
  menu_option_required_badge: string;
  /** Add-to-cart button on an item with options; `{label}` + `{price}` estimate. */
  cart_add_with_price: string;
  /** Blocked-add notice naming the missing required group (`{group}`). */
  cart_option_required_notice: string;
  /** One picked selection under a cart/checkout line (`{group}`, `{option}`). */
  cart_selection_line: string;

  // ── checkout ───────────────────────────────────────────────────────────
  checkout_title: string;
  checkout_cart_title: string;
  checkout_total: string;
  checkout_order_type: string;
  checkout_name: string;
  checkout_name_placeholder: string;
  checkout_table: string;
  checkout_table_placeholder: string;
  checkout_phone: string;
  checkout_notes: string;
  checkout_notes_placeholder: string;
  /** Optional promo-code field (#197). */
  checkout_discount_code: string;
  checkout_discount_code_placeholder: string;
  /** Discount amount row; the value always comes from the server. */
  checkout_discount: string;
  /** Receipt lines on the confirmation (#309/#312). */
  checkout_subtotal: string;
  checkout_service_charge: string;
  checkout_tax: string;
  checkout_tip: string;
  checkout_tip_placeholder: string;
  /** Hint under the form while the cart is still empty. */
  checkout_empty_hint: string;
  /** Submit button; `{type}` is the resolved order-type label. */
  checkout_submit: string;
  checkout_success_title: string;
  checkout_success_body: string;
  /** Collapsed disclosure holding the cross-device tracking token. */
  checkout_tracking_token: string;
  checkout_success_toast: string;
  checkout_failed_toast: string;
  checkout_loading: string;
  /** Toast when the server reports a missing required option (400). */
  checkout_required_option_missing: string;
  /** Toast when the server rejects the submitted selections (400). */
  checkout_invalid_option_selection: string;

  // ── my orders ──────────────────────────────────────────────────────────
  orders_my: string;
  orders_loading: string;
  orders_number_label: string;
  /** "Placed {relative} — {absolute}"; both values are already formatted. */
  orders_recorded_at: string;
  orders_remove: string;
  orders_empty_short: string;
  orders_empty_body: string;
  orders_list_subtitle: string;
  orders_remove_note: string;
  /** Explanation shown instead of a (broken) tracking link in history cards. */
  orders_track_note: string;
  // ── order tracking ─────────────────────────────────────────────────────
  track_order: string;
  track_loading: string;
  track_not_found_title: string;
  track_not_found_body: string;
  /** `{status}` is a resolved status label. */
  track_current_status: string;
  /** Pill beside the active step in the progress rail. */
  track_current_status_badge: string;
  /** Heading above the progress rail on the tracking page. */
  track_timeline_title: string;
  /** `{status}` is the resolved label of the next step. */
  track_next_step: string;
  /** Per-step timestamp under a reached step; `{date}` is already formatted. */
  track_timeline_step_at: string;
  track_cancelled_notice: string;
  track_items_title: string;
  /** Applied promo code on the tracking page; `{code}` is the server's text. */
  track_discount_code_line: string;
  track_order_type_line: string;
  /** Appended to the order-type line when a table was given. */
  track_table_suffix: string;
  track_customer_line: string;
  track_created_at_line: string;
  /** The customer's own note, shown back to them; `{note}` is verbatim. */
  track_note_line: string;
  /** `{minutes}` is already formatted in the menu's language. */
  track_eta_line: string;
  track_last_updated_line: string;
  /** Connection-failure card on the tracking page (title / body). */
  track_error_connection_title: string;
  track_error_connection_body: string;
  /** Temporary server-failure card on the tracking page (title / body). */
  track_error_temporary_title: string;
  track_error_temporary_body: string;
  track_cancel_title: string;
  track_cancel_reason_label: string;
  track_cancel_reason_placeholder: string;
  track_cancel_confirm: string;
  track_cancel_unavailable: string;
  track_cancel_success_toast: string;
  track_cancel_failed_toast: string;
  track_receipt_title: string;
  track_print_receipt: string;

  // ── item rating ────────────────────────────────────────────────────────
  /** Aggregate line; `{average}` and `{count}` are already formatted. */
  rating_summary: string;
  /** Shown when the item has no visible ratings yet. */
  rating_no_ratings: string;
  /** Star picker label. */
  rating_your_rating: string;
  /** Per-star `aria-label`; `{stars}` is already formatted. */
  rating_star_option: string;
  /** Optional comment field. */
  rating_comment_label: string;
  rating_comment_placeholder: string;
  /** Submit button. */
  rating_submit: string;
  /** Toast when the aggregate cannot be loaded. */
  rating_load_failed_toast: string;
  /** Toast fallbacks around the save. */
  rating_saved_toast: string;
  rating_failed_toast: string;
  /** Loading line while the aggregate is being fetched. */
  rating_loading: string;
  /** Zod messages for the rating form. */
  rating_stars_invalid: string;
  rating_comment_too_long: string;

  // ── recommendations ──────────────────────────────────────────────────
  /** Heading above the context-aware picks strip. */
  reco_title: string;
  /** Strip badge for `morning_combo` picks. */
  reco_reason_morning_combo: string;
  /** Strip badge for `evening_drink` picks. */
  reco_reason_evening_drink: string;
  /** Strip badge for `history_repeat` picks. */
  reco_reason_history_repeat: string;
  /** Add button `aria-label` on a plain pick; `{name}` is the item. */
  reco_add_aria: string;
  /** Inline confirmation after an add; `{name}` is the item. */
  reco_added_notice: string;
  /** Button that opens the option picker for a pick with option groups. */
  reco_choose_options: string;
  /** `aria-label` of that button; `{name}` is the item (visible label first). */
  reco_choose_options_aria: string;

  // ── complaint (public form) ───────────────────────────────────────────
  complaint_title: string;
  complaint_subtitle: string;
  complaint_loading: string;
  complaint_type_label: string;
  complaint_type_placeholder: string;
  complaint_type_food_quality: string;
  complaint_type_service: string;
  complaint_type_hygiene: string;
  complaint_type_delivery: string;
  complaint_type_other: string;
  complaint_text_label: string;
  complaint_text_placeholder: string;
  complaint_text_max: string;
  complaint_contact_label: string;
  complaint_contact_placeholder: string;
  complaint_order_id_label: string;
  complaint_order_id_placeholder: string;
  complaint_submit: string;
  complaint_success_title: string;
  complaint_success_body: string;
  complaint_success_again: string;
  complaint_menu_link: string;
  /** The public lookup page (`/complaint/[token]`) and the one-time link. */
  complaint_lookup_title: string;
  complaint_lookup_loading: string;
  complaint_lookup_not_found_title: string;
  complaint_lookup_not_found_body: string;
  complaint_lookup_error_title: string;
  complaint_lookup_error_body: string;
  complaint_lookup_status: string;
  complaint_lookup_created_at: string;
  complaint_lookup_reply_title: string;
  complaint_lookup_no_reply: string;
  complaint_lookup_replied_at: string;
  complaint_lookup_token_title: string;
  complaint_lookup_token_body: string;
  complaint_lookup_token_warning: string;
  complaint_copy_lookup_link: string;
  complaint_lookup_link_copied: string;
  complaint_lookup_copy_failed: string;
  complaint_open_lookup: string;
  complaint_status_new: string;
  complaint_status_in_review: string;
  complaint_status_resolved: string;
  complaint_status_rejected: string;

  // ── common ─────────────────────────────────────────────────────────────
  common_optional: string;
  common_back_home: string;
  common_back_to_menu: string;
  common_retry: string;
  common_cancel: string;
  common_select: string;
  common_please_wait: string;

  // ── zod validation messages ────────────────────────────────────────────
  checkout_type_required: string;
  checkout_table_too_long: string;
  checkout_name_min: string;
  checkout_name_too_long: string;
  checkout_phone_invalid: string;
  checkout_notes_too_long: string;
  checkout_discount_code_too_long: string;
  checkout_table_required: string;
  checkout_tip_invalid: string;
  track_cancel_reason_too_long: string;

  // ── order payment callback / result (#312) ─────────────────────────────
  payment_callback_title: string;
  payment_callback_verifying: string;
  /** No usable trackId in the URL - nothing can be verified. */
  payment_callback_invalid: string;
  payment_callback_retry: string;
  payment_callback_back: string;
  /** Shown when the gateway reports `success=0` without a server error. */
  payment_callback_failed: string;
  payment_verify_error_conflict: string;
  payment_verify_error_gateway: string;
  payment_verify_error_unavailable: string;
  payment_verify_error_auth: string;
  payment_verify_error_unknown: string;
  payment_result_title: string;
  payment_result_paid_title: string;
  payment_result_paid_body: string;
  payment_result_failed_title: string;
  payment_result_failed_body: string;
  /** Label of the order UUID shown on the result page. */
  payment_result_order_id: string;
  payment_result_orders: string;
  payment_result_home: string;

  // ── order status / type ────────────────────────────────────────────────
  // `ORDER_STATUS_FA` / `ORDER_TYPE_FA` stay the dashboard's Persian source; these
  // are the per-language copies the public pages read.
  order_status_pending: string;
  order_status_confirmed: string;
  order_status_preparing: string;
  order_status_ready: string;
  order_status_served: string;
  order_status_completed: string;
  order_status_cancelled: string;
  order_type_dine_in: string;
  order_type_takeaway: string;
  order_type_delivery: string;
}

/**
 * The four menu languages, each a complete `PublicStrings`. Typed as the full
 * interface on purpose: dropping a key from one locale fails the build instead of
 * shipping a blank label.
 */
export const PUBLIC_STRINGS: Record<
  "fa" | "en" | "ar" | "tr",
  PublicStrings
> = {
  fa: {
    menu_search_placeholder: "جستجو در غذاها...",
    menu_search_placeholder_short: "جستجو...",
    menu_search_aria: "جستجو در آیتم‌های منو",
    menu_categories_aria: "دسته‌بندی‌ها",
    menu_category_filter_aria: "فیلتر دسته‌بندی",
    menu_all_categories: "همه",
    menu_no_results: "موردی پیدا نشد.",
    menu_empty: "هنوز آیتمی در این منو ثبت نشده است.",
    menu_items_count: "{count} آیتم",
    menu_categories_count: "{count} دسته‌بندی",
    menu_ordering_disabled: "ثبت سفارش آنلاین در این منو فعال نیست.",
    menu_unavailable: "ناموجود",
    menu_digital_menu: "منوی دیجیتال",
    menu_footer_classic: "{name} — برای سفارش به صندوق مراجعه کنید",
    menu_footer_midnight: "{name} — تجربه‌ای متفاوت",
    menu_footer_garden: "{name} — سفارش آنلاین، بدون انتظار در صف",
    menu_footer_ocean: "{name} — سفارش تازه از دل دریا",
    menu_footer_blossom: "{name} — شیرینی هر لحظه",
    menu_footer_sunset: "{name} — گرم و خوشمزه، مثل غروب",
    menu_page_title: "{name} | منوی دیجیتال آوید",
    menu_not_found_title: "منو پیدا نشد",
    menu_not_found_body:
      "نشانی واردشده معتبر نیست یا منو حذف شده است. لطفاً نشانی را بررسی کنید یا از رستوران بخواهید لینک جدید بدهد.",
    menu_error_title: "خطا در دریافت منو",
    menu_error_body: "اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.",
    menu_loading_label: "در حال بارگذاری منو",
    menu_offline_badge: "شما آفلاین هستید — نسخه ذخیره‌شده منو نمایش داده می‌شود",
    menu_working_hours: "ساعت کاری",
    menu_payment_methods: "روش‌های پرداخت",
    day_sat: "شنبه",
    day_sun: "یکشنبه",
    day_mon: "دوشنبه",
    day_tue: "سه‌شنبه",
    day_wed: "چهارشنبه",
    day_thu: "پنجشنبه",
    day_fri: "جمعه",
    payment_cash: "نقدی",
    payment_card: "کارت",
    payment_online: "آنلاین",
    payment_wallet: "کیف پول",

    cart_add: "افزودن",
    cart_increase_qty: "افزایش تعداد",
    cart_decrease_qty: "کاهش تعداد",
    cart_remove: "حذف",
    cart_items_count: "{count} آیتم",
    cart_clear: "خالی کردن",
    cart_clear_confirm: "برای تأیید دوباره بزنید",
    cart_checkout: "تسویه حساب",
    cart_open_lines: "باز کردن فهرست سبد",
    cart_close_lines: "بستن فهرست سبد",
    cart_removed: "«{name}» از سبد حذف شد",
    cart_remove_item: "حذف آیتم",
    cart_empty_toast: "سبد خرید خالی است",
    cart_empty_short: "سبد خرید خالی است.",

    menu_option_required_badge: "ضروری",
    cart_add_with_price: "{label} · {price}",
    cart_option_required_notice: "لطفاً «{group}» را انتخاب کنید",
    cart_selection_line: "{group}: {option}",

    checkout_title: "تسویه حساب",
    checkout_cart_title: "سبد خرید",
    checkout_total: "مبلغ کل",
    checkout_order_type: "نوع سفارش",
    checkout_name: "نام شما",
    checkout_name_placeholder: "مثلاً علی رضایی",
    checkout_table: "شماره میز",
    checkout_table_placeholder: "مثلاً ۵",
    checkout_phone: "شماره تماس",
    checkout_notes: "یادداشت",
    checkout_notes_placeholder: "مثلاً بدون پیاز",
    checkout_discount_code: "کد تخفیف",
    checkout_discount_code_placeholder: "مثلاً AVID10",
    checkout_discount: "تخفیف",
    checkout_subtotal: "جمع اقلام",
    checkout_service_charge: "حق سرویس",
    checkout_tax: "مالیات",
    checkout_tip: "انعام",
    checkout_tip_placeholder: "مثلاً ۵۰۰۰",
    checkout_empty_hint:
      "برای ثبت سفارش ابتدا از منو دست‌کم یک آیتم به سبد اضافه کنید.",
    checkout_submit: "ثبت سفارش ({type})",
    checkout_success_title: "سفارش شما ثبت شد",
    checkout_success_body:
      "سفارش شما ثبت شد. این شماره را نگه دارید تا بتوانید سفارش را پیگیری کنید.",
    checkout_tracking_token: "توکن پیگیری (برای پیگیری از دستگاه دیگر)",
    checkout_success_toast: "سفارش ثبت شد",
    checkout_failed_toast: "ثبت سفارش انجام نشد",
    checkout_loading: "در حال بارگذاری...",
    checkout_required_option_missing:
      "یک گزینه ضروری انتخاب نشده است؛ لطفاً انتخاب‌ها را بررسی کنید",
    checkout_invalid_option_selection:
      "برخی گزینه‌ها معتبر نیستند؛ لطفاً دوباره انتخاب کنید",

    payment_callback_title: "نتیجه پرداخت",
    payment_callback_verifying: "در حال تأیید پرداخت...",
    payment_callback_invalid:
      "اطلاعات پرداخت در این صفحه دیده نشد. اگر مبلغی از حساب شما کسر شده، وضعیت سفارش را از صفحهٔ سفارش‌ها بررسی کنید.",
    payment_callback_retry: "تلاش دوباره",
    payment_callback_back: "بازگشت به سفارش‌های من",
    payment_callback_failed: "پرداخت ناموفق بود.",
    payment_verify_error_conflict:
      "وضعیت این پرداخت تغییر کرده است؛ سفارش را دوباره بررسی کنید.",
    payment_verify_error_gateway:
      "تأیید پرداخت از سمت درگاه انجام نشد؛ کمی بعد دوباره تلاش کنید.",
    payment_verify_error_unavailable:
      "پرداخت آنلاین روی این سرور فعال نیست.",
    payment_verify_error_auth: "برای بررسی این پرداخت دوباره وارد شوید.",
    payment_verify_error_unknown: "تأیید پرداخت انجام نشد؛ دوباره تلاش کنید.",
    payment_result_title: "نتیجه پرداخت",
    payment_result_paid_title: "پرداخت با موفقیت انجام شد",
    payment_result_paid_body: "مبلغ پرداخت روی سفارش شما ثبت شد.",
    payment_result_failed_title: "پرداخت انجام نشد",
    payment_result_failed_body:
      "اگر مبلغی از حساب شما کسر شده، کمی بعد وضعیت سفارش را بررسی کنید یا دوباره تلاش کنید.",
    payment_result_order_id: "شناسه سفارش",
    payment_result_orders: "سفارش‌های من",
    payment_result_home: "بازگشت به خانه",

    orders_my: "سفارشات من",
    orders_loading: "در حال بارگذاری سفارشات...",
    orders_number_label: "شماره سفارش",
    orders_recorded_at: "ثبت‌شده {relative} — {absolute}",
    orders_remove: "حذف از فهرست",
    orders_empty_short: "هنوز سفارشی ثبت نکرده‌اید",
    orders_empty_body:
      "سفارش‌هایی که از همین مرورگر ثبت می‌کنید اینجا نگه داشته می‌شوند تا بتوانید پیگیری‌شان کنید.",
    orders_list_subtitle: "سفارش‌هایی که از این مرورگر ثبت شده‌اند",
    orders_remove_note:
      "حذف یک سفارش از این فهرست، سفارش را در رستوران لغو نمی‌کند.",
    orders_track_note:
      "لینک پیگیری فقط هنگام ثبت سفارش نمایش داده می‌شود و برای امنیت ذخیره نمی‌گردد.",

    track_order: "پیگیری سفارش",
    track_loading: "در حال دریافت وضعیت سفارش...",
    track_not_found_title: "سفارش پیدا نشد",
    track_not_found_body: "لینک پیگیری معتبر نیست یا توکن اشتباه است.",
    track_current_status: "وضعیت فعلی: {status}",
    track_current_status_badge: "وضعیت فعلی",
    track_timeline_title: "مراحل سفارش",
    track_next_step: "مرحله بعدی: {status}",
    track_timeline_step_at: "زمان انجام: {date}",
    track_cancelled_notice: "این سفارش لغو شده است.",
    track_items_title: "اقلام سفارش",
    track_discount_code_line: "کد تخفیف: {code}",
    track_order_type_line: "نوع سفارش: {type}",
    track_table_suffix: " — میز {table}",
    track_customer_line: "ثبت‌کننده: {name}",
    track_note_line: "یادداشت شما: {note}",
    track_created_at_line: "زمان ثبت: {date}",
    track_eta_line: "زمان تقریبی آماده‌سازی: {minutes} دقیقه",
    track_last_updated_line: "آخرین بروزرسانی وضعیت: {relative}",
    track_error_connection_title: "اتصال برقرار نشد",
    track_error_connection_body:
      "اتصال اینترنت خود را بررسی کنید و دوباره تلاش کنید.",
    track_error_temporary_title: "خطای موقت در سرور",
    track_error_temporary_body:
      "مشکلی موقت پیش آمده است؛ لطفاً کمی بعد دوباره تلاش کنید.",
    track_cancel_title: "لغو سفارش",
    track_cancel_reason_label: "دلیل لغو سفارش (اختیاری)",
    track_cancel_reason_placeholder: "مثلاً سفارش به‌اشتباه ثبت شده است",
    track_cancel_confirm: "بله، سفارش را لغو کن",
    track_cancel_unavailable: "در این مرحله دیگر امکان لغو سفارش وجود ندارد.",
    track_cancel_success_toast: "سفارش لغو شد",
    track_cancel_failed_toast: "لغو سفارش انجام نشد",
    track_receipt_title: "رسید سفارش",
    track_print_receipt: "چاپ رسید",

    rating_summary: "{average} از ۵ · {count} نظر",
    rating_no_ratings: "هنوز امتیازی ثبت نشده است",
    rating_your_rating: "امتیاز شما",
    rating_star_option: "امتیاز {stars}",
    rating_comment_label: "نظر شما",
    rating_comment_placeholder: "مثلاً طعم عالی بود",
    rating_submit: "ثبت امتیاز",
    rating_load_failed_toast: "دریافت امتیازها انجام نشد",
    rating_saved_toast: "امتیاز شما ثبت شد",
    rating_failed_toast: "ثبت امتیاز انجام نشد",
    rating_loading: "در حال دریافت امتیازها...",
    rating_stars_invalid: "امتیاز باید بین ۱ تا ۵ باشد",
    rating_comment_too_long: "نظر حداکثر ۵۰۰ حرف باشد",

    reco_title: "پیشنهادهای ما",
    reco_reason_morning_combo: "ترکیب پیشنهادی صبحانه",
    reco_reason_evening_drink: "نوشیدنی پیشنهادی عصر",
    reco_reason_history_repeat: "بر اساس بازدید قبلی شما",
    reco_add_aria: "افزودن {name} به سبد خرید",
    reco_added_notice: "«{name}» به سبد خرید اضافه شد",
    reco_choose_options: "انتخاب گزینه‌ها",
    reco_choose_options_aria: "انتخاب گزینه‌ها — {name}",

    complaint_title: "ثبت شکایت",
    complaint_subtitle:
      "نظر شما درباره منوی {slug} برای ما مهم است؛ مشکل را بنویسید تا پیگیری کنیم.",
    complaint_loading: "در حال دریافت...",
    complaint_type_label: "نوع شکایت",
    complaint_type_placeholder: "نوع شکایت را انتخاب کنید",
    complaint_type_food_quality: "کیفیت غذا",
    complaint_type_service: "خدمات",
    complaint_type_hygiene: "بهداشت",
    complaint_type_delivery: "تحویل و ارسال",
    complaint_type_other: "سایر",
    complaint_text_label: "متن شکایت",
    complaint_text_placeholder:
      "لطفاً مشکل را با جزئیات بنویسید (حداقل ۱۰ حرف)...",
    complaint_text_max: "حداکثر ۲۰۰۰ حرف",
    complaint_contact_label: "راه ارتباطی",
    complaint_contact_placeholder: "شماره تماس یا ایمیل (اختیاری)",
    complaint_order_id_label: "شماره پیگیری سفارش",
    complaint_order_id_placeholder: "اختیاری — در صورت مرتبط بودن با سفارش",
    complaint_submit: "ثبت شکایت",
    complaint_success_title: "شکایت شما ثبت شد",
    complaint_success_body:
      "از اینکه نظرتان را با ما در میان گذاشتید سپاسگزاریم. نتیجه بررسی از همین‌جا به اطلاع شما می‌رسد.",
    complaint_success_again: "ثبت شکایت دیگر",
    complaint_menu_link: "ثبت شکایت",
    complaint_lookup_title: "پیگیری شکایت",
    complaint_lookup_loading: "در حال دریافت وضعیت شکایت...",
    complaint_lookup_not_found_title: "شکایت پیدا نشد",
    complaint_lookup_not_found_body:
      "این لینک معتبر نیست یا شکایت حذف شده است. لطفاً لینک را بررسی کنید.",
    complaint_lookup_error_title: "خطا در دریافت شکایت",
    complaint_lookup_error_body:
      "اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.",
    complaint_lookup_status: "وضعیت شکایت",
    complaint_lookup_created_at: "ثبت شده در {date}",
    complaint_lookup_reply_title: "پاسخ تیم پشتیبانی",
    complaint_lookup_no_reply: "هنوز پاسخی ثبت نشده است",
    complaint_lookup_replied_at: "پاسخ در {date}",
    complaint_lookup_token_title: "لینک پیگیری شکایت شما",
    complaint_lookup_token_body:
      "با این لینک می‌توانید وضعیت شکایت و پاسخ آن را ببینید. لینک را جایی امن ذخیره کنید.",
    complaint_lookup_token_warning:
      "این لینک فقط یک بار نمایش داده می‌شود و قابل بازیابی نیست.",
    complaint_copy_lookup_link: "کپی لینک",
    complaint_lookup_link_copied: "لینک پیگیری کپی شد",
    complaint_lookup_copy_failed:
      "کپی لینک انجام نشد؛ لینک را دستی انتخاب کنید",
    complaint_open_lookup: "مشاهده صفحه پیگیری",
    complaint_status_new: "جدید",
    complaint_status_in_review: "در حال بررسی",
    complaint_status_resolved: "رسیدگی شد",
    complaint_status_rejected: "رد شد",

    common_optional: "(اختیاری)",
    common_back_home: "بازگشت به خانه",
    common_back_to_menu: "بازگشت به منو",
    common_retry: "تلاش مجدد",
    common_cancel: "انصراف",
    common_select: "انتخاب کنید",
    common_please_wait: "لطفا صبر کنید...",

    checkout_type_required: "نوع سفارش را انتخاب کنید",
    checkout_table_too_long: "شماره میز طولانی است",
    checkout_name_min: "نام باید حداقل ۲ حرف باشد",
    checkout_name_too_long: "نام طولانی است",
    checkout_phone_invalid: "شماره موبایل معتبر نیست (مثل 09123456789)",
    checkout_notes_too_long: "یادداشت طولانی است",
    checkout_discount_code_too_long: "کد تخفیف طولانی است",
    checkout_table_required: "برای سفارش حضوری، شماره میز الزامی است",
    checkout_tip_invalid: "مبلغ انعام معتبر نیست",
    track_cancel_reason_too_long: "دلیل طولانی است",

    order_status_pending: "در انتظار تایید",
    order_status_confirmed: "تایید شده",
    order_status_preparing: "در حال آماده‌سازی",
    order_status_ready: "آماده",
    order_status_served: "سرو شد",
    order_status_completed: "تکمیل شد",
    order_status_cancelled: "لغو شد",
    order_type_dine_in: "حضوری",
    order_type_takeaway: "بیرون‌بر",
    order_type_delivery: "ارسال",
  },

  en: {
    menu_search_placeholder: "Search dishes...",
    menu_search_placeholder_short: "Search...",
    menu_search_aria: "Search menu items",
    menu_categories_aria: "Categories",
    menu_category_filter_aria: "Category filter",
    menu_all_categories: "All",
    menu_no_results: "Nothing found.",
    menu_empty: "No items have been added to this menu yet.",
    menu_items_count: "{count} items",
    menu_categories_count: "{count} categories",
    menu_ordering_disabled: "Online ordering is not enabled for this menu.",
    menu_unavailable: "Unavailable",
    menu_digital_menu: "Digital menu",
    menu_footer_classic: "{name} — please place your order at the counter",
    menu_footer_midnight: "{name} — a different experience",
    menu_footer_garden: "{name} — order online, no queue",
    menu_footer_ocean: "{name} — fresh orders from the sea",
    menu_footer_blossom: "{name} — a little sweetness in every bite",
    menu_footer_sunset: "{name} — warm and tasty, like a sunset",
    menu_page_title: "{name} | Avid digital menu",
    menu_not_found_title: "Menu not found",
    menu_not_found_body:
      "The address you entered is not valid, or the menu has been removed. Please check the address or ask the restaurant for a new link.",
    menu_error_title: "Error loading the menu",
    menu_error_body: "Check your internet connection and try again.",
    menu_loading_label: "Loading the menu",
    menu_offline_badge: "You are offline — showing the saved copy of the menu",
    menu_working_hours: "Opening hours",
    menu_payment_methods: "Payment methods",
    day_sat: "Saturday",
    day_sun: "Sunday",
    day_mon: "Monday",
    day_tue: "Tuesday",
    day_wed: "Wednesday",
    day_thu: "Thursday",
    day_fri: "Friday",
    payment_cash: "Cash",
    payment_card: "Card",
    payment_online: "Online",
    payment_wallet: "Wallet",

    cart_add: "Add",
    cart_increase_qty: "Increase quantity",
    cart_decrease_qty: "Decrease quantity",
    cart_remove: "Remove",
    cart_items_count: "{count} items",
    cart_clear: "Clear",
    cart_clear_confirm: "Tap again to confirm",
    cart_checkout: "Checkout",
    cart_open_lines: "Open the cart list",
    cart_close_lines: "Close the cart list",
    cart_removed: "«{name}» was removed from the cart",
    cart_remove_item: "Remove item",
    cart_empty_toast: "Your cart is empty",
    cart_empty_short: "Your cart is empty.",

    menu_option_required_badge: "Required",
    cart_add_with_price: "{label} · {price}",
    cart_option_required_notice: "Please select an option for «{group}»",
    cart_selection_line: "{group}: {option}",

    checkout_title: "Checkout",
    checkout_cart_title: "Cart",
    checkout_total: "Total",
    checkout_order_type: "Order type",
    checkout_name: "Your name",
    checkout_name_placeholder: "e.g. Alex Rivera",
    checkout_table: "Table number",
    checkout_table_placeholder: "e.g. 5",
    checkout_phone: "Phone number",
    checkout_notes: "Note",
    checkout_notes_placeholder: "e.g. without onions",
    checkout_discount_code: "Discount code",
    checkout_discount_code_placeholder: "e.g. AVID10",
    checkout_discount: "Discount",
    checkout_subtotal: "Items total",
    checkout_service_charge: "Service charge",
    checkout_tax: "Tax",
    checkout_tip: "Tip",
    checkout_tip_placeholder: "e.g. 5000",
    checkout_empty_hint:
      "Add at least one item from the menu to your cart before placing the order.",
    checkout_submit: "Place order ({type})",
    checkout_success_title: "Your order has been placed",
    checkout_success_body:
      "Your order has been placed. Keep this number so you can track the order.",
    checkout_tracking_token: "Tracking token (to track from another device)",
    checkout_success_toast: "Order placed",
    checkout_failed_toast: "The order could not be placed",
    checkout_loading: "Loading...",
    checkout_required_option_missing:
      "A required option is missing — please review your selections",
    checkout_invalid_option_selection:
      "Some selections are invalid — please choose again",

    payment_callback_title: "Payment result",
    payment_callback_verifying: "Confirming the payment...",
    payment_callback_invalid:
      "Payment information was not found on this page. If you were charged, check the order status on your orders page.",
    payment_callback_retry: "Try again",
    payment_callback_back: "Back to my orders",
    payment_callback_failed: "The payment failed.",
    payment_verify_error_conflict:
      "This payment has changed state; please check the order again.",
    payment_verify_error_gateway:
      "The gateway could not confirm the payment; please try again in a moment.",
    payment_verify_error_unavailable:
      "Online payment is not enabled on this server.",
    payment_verify_error_auth: "Sign in again to check this payment.",
    payment_verify_error_unknown:
      "The payment could not be confirmed; please try again.",
    payment_result_title: "Payment result",
    payment_result_paid_title: "Payment completed",
    payment_result_paid_body: "The amount was recorded on your order.",
    payment_result_failed_title: "Payment failed",
    payment_result_failed_body:
      "If you were charged, check the order status in a moment or try again.",
    payment_result_order_id: "Order ID",
    payment_result_orders: "My orders",
    payment_result_home: "Back to home",

    orders_my: "My orders",
    orders_loading: "Loading your orders...",
    orders_number_label: "Order number",
    orders_recorded_at: "Placed {relative} — {absolute}",
    orders_remove: "Remove from the list",
    orders_empty_short: "You have not placed any orders yet",
    orders_empty_body:
      "Orders placed from this browser are kept here so you can track them.",
    orders_list_subtitle: "Orders placed from this browser",
    orders_remove_note:
      "Removing an order from this list does not cancel it at the restaurant.",
    orders_track_note:
      "The tracking link is shown only when placing the order and is not stored for security reasons.",

    track_order: "Track order",
    track_loading: "Loading the order status...",
    track_not_found_title: "Order not found",
    track_not_found_body:
      "The tracking link is not valid, or the token is wrong.",
    track_current_status: "Current status: {status}",
    track_current_status_badge: "Current",
    track_timeline_title: "Order progress",
    track_next_step: "Next step: {status}",
    track_timeline_step_at: "Completed at: {date}",
    track_cancelled_notice: "This order has been cancelled.",
    track_items_title: "Order items",
    track_discount_code_line: "Discount code: {code}",
    track_order_type_line: "Order type: {type}",
    track_table_suffix: " — table {table}",
    track_customer_line: "Placed by: {name}",
    track_note_line: "Your note: {note}",
    track_created_at_line: "Placed at: {date}",
    track_eta_line: "Estimated prep time: {minutes} min",
    track_last_updated_line: "Last status update: {relative}",
    track_error_connection_title: "Connection failed",
    track_error_connection_body:
      "Check your internet connection and try again.",
    track_error_temporary_title: "Temporary server error",
    track_error_temporary_body:
      "Something went wrong on our side; please try again in a moment.",
    track_cancel_title: "Cancel order",
    track_cancel_reason_label: "Reason for cancelling (optional)",
    track_cancel_reason_placeholder: "e.g. the order was placed by mistake",
    track_cancel_confirm: "Yes, cancel the order",
    track_cancel_unavailable:
      "The order can no longer be cancelled at this stage.",
    track_cancel_success_toast: "Order cancelled",
    track_cancel_failed_toast: "The order could not be cancelled",
    track_receipt_title: "Order receipt",
    track_print_receipt: "Print receipt",

    rating_summary: "{average} out of 5 · {count} reviews",
    rating_no_ratings: "No ratings yet",
    rating_your_rating: "Your rating",
    rating_star_option: "{stars} stars",
    rating_comment_label: "Your review",
    rating_comment_placeholder: "e.g. the taste was excellent",
    rating_submit: "Submit rating",
    rating_load_failed_toast: "Could not load the ratings",
    rating_saved_toast: "Your rating was saved",
    rating_failed_toast: "The rating could not be saved",
    rating_loading: "Loading the ratings...",
    rating_stars_invalid: "The rating must be between 1 and 5",
    rating_comment_too_long: "The review must be at most 500 characters",

    reco_title: "Our picks for you",
    reco_reason_morning_combo: "Morning combo pick",
    reco_reason_evening_drink: "Evening drink pick",
    reco_reason_history_repeat: "Based on what you viewed",
    reco_add_aria: "Add {name} to cart",
    reco_added_notice: "“{name}” added to cart",
    reco_choose_options: "Choose options",
    reco_choose_options_aria: "Choose options — {name}",

    complaint_title: "Submit a complaint",
    complaint_subtitle:
      "Your feedback about menu {slug} matters to us; write the issue so we can follow up.",
    complaint_loading: "Loading...",
    complaint_type_label: "Complaint type",
    complaint_type_placeholder: "Choose a complaint type",
    complaint_type_food_quality: "Food quality",
    complaint_type_service: "Service",
    complaint_type_hygiene: "Hygiene",
    complaint_type_delivery: "Delivery",
    complaint_type_other: "Other",
    complaint_text_label: "Complaint text",
    complaint_text_placeholder:
      "Please describe the issue in detail (at least 10 characters)...",
    complaint_text_max: "Maximum 2000 characters",
    complaint_contact_label: "Contact",
    complaint_contact_placeholder: "Phone or email (optional)",
    complaint_order_id_label: "Order tracking number",
    complaint_order_id_placeholder: "Optional — if related to an order",
    complaint_submit: "Submit complaint",
    complaint_success_title: "Your complaint has been submitted",
    complaint_success_body:
      "Thank you for sharing your feedback. We will let you know the outcome here.",
    complaint_success_again: "Submit another complaint",
    complaint_menu_link: "Submit a complaint",
    complaint_lookup_title: "Track your complaint",
    complaint_lookup_loading: "Loading the complaint status...",
    complaint_lookup_not_found_title: "Complaint not found",
    complaint_lookup_not_found_body:
      "This link is not valid, or the complaint has been removed. Please check the link.",
    complaint_lookup_error_title: "Error loading the complaint",
    complaint_lookup_error_body:
      "Check your internet connection and try again.",
    complaint_lookup_status: "Complaint status",
    complaint_lookup_created_at: "Submitted on {date}",
    complaint_lookup_reply_title: "Reply from the support team",
    complaint_lookup_no_reply: "No reply has been recorded yet",
    complaint_lookup_replied_at: "Replied on {date}",
    complaint_lookup_token_title: "Your complaint tracking link",
    complaint_lookup_token_body:
      "Use this link to see the complaint's status and reply. Keep it somewhere safe.",
    complaint_lookup_token_warning:
      "This link is shown only once and cannot be recovered.",
    complaint_copy_lookup_link: "Copy link",
    complaint_lookup_link_copied: "Tracking link copied",
    complaint_lookup_copy_failed:
      "Could not copy the link; please select it manually",
    complaint_open_lookup: "Open the tracking page",
    complaint_status_new: "New",
    complaint_status_in_review: "Under review",
    complaint_status_resolved: "Resolved",
    complaint_status_rejected: "Rejected",

    common_optional: "(optional)",
    common_back_home: "Back to home",
    common_back_to_menu: "Back to the menu",
    common_retry: "Try again",
    common_cancel: "Go back",
    common_select: "Select",
    common_please_wait: "Please wait...",

    checkout_type_required: "Choose an order type",
    checkout_table_too_long: "The table number is too long",
    checkout_name_min: "The name must be at least 2 characters",
    checkout_name_too_long: "The name is too long",
    checkout_phone_invalid: "The mobile number is not valid (e.g. 09123456789)",
    checkout_notes_too_long: "The note is too long",
    checkout_discount_code_too_long: "The discount code is too long",
    checkout_table_required: "A table number is required for a dine-in order",
    checkout_tip_invalid: "The tip amount is not valid",
    track_cancel_reason_too_long: "The reason is too long",

    order_status_pending: "Awaiting confirmation",
    order_status_confirmed: "Confirmed",
    order_status_preparing: "Being prepared",
    order_status_ready: "Ready",
    order_status_served: "Served",
    order_status_completed: "Completed",
    order_status_cancelled: "Cancelled",
    order_type_dine_in: "Dine in",
    order_type_takeaway: "Takeaway",
    order_type_delivery: "Delivery",
  },

  ar: {
    menu_search_placeholder: "ابحث في الأطباق...",
    menu_search_placeholder_short: "ابحث...",
    menu_search_aria: "البحث في عناصر القائمة",
    menu_categories_aria: "الأقسام",
    menu_category_filter_aria: "تصفية حسب القسم",
    menu_all_categories: "الكل",
    menu_no_results: "لم يتم العثور على أي شيء.",
    menu_empty: "لم تتم إضافة أي عناصر إلى هذه القائمة بعد.",
    menu_items_count: "{count} عنصر",
    menu_categories_count: "{count} أقسام",
    menu_ordering_disabled: "الطلب عبر الإنترنت غير مفعّل في هذه القائمة.",
    menu_unavailable: "غير متوفر",
    menu_digital_menu: "قائمة رقمية",
    menu_footer_classic: "{name} — يرجى تقديم الطلبات عند الصندوق",
    menu_footer_midnight: "{name} — تجربة مختلفة",
    menu_footer_garden: "{name} — اطلب عبر الإنترنت دون انتظار في الطابور",
    menu_footer_ocean: "{name} — طلبات طازجة من البحر",
    menu_footer_blossom: "{name} — حلاوة في كل لحظة",
    menu_footer_sunset: "{name} — دافئ ولذيذ كالغروب",
    menu_page_title: "{name} | قائمة آوید الرقمية",
    menu_not_found_title: "لم يتم العثور على القائمة",
    menu_not_found_body:
      "العنوان الذي أدخلته غير صالح أو تم حذف القائمة. يرجى التحقق من العنوان أو مطالبة المطعم برابط جديد.",
    menu_error_title: "خطأ في تحميل القائمة",
    menu_error_body: "يرجى التحقق من اتصالك بالإنترنت والمحاولة مرة أخرى.",
    menu_loading_label: "جارٍ تحميل القائمة",
    menu_offline_badge: "أنت غير متصل — يتم عرض النسخة المحفوظة من القائمة",
    menu_working_hours: "ساعات العمل",
    menu_payment_methods: "طرق الدفع",
    day_sat: "السبت",
    day_sun: "الأحد",
    day_mon: "الاثنين",
    day_tue: "الثلاثاء",
    day_wed: "الأربعاء",
    day_thu: "الخميس",
    day_fri: "الجمعة",
    payment_cash: "نقداً",
    payment_card: "بطاقة",
    payment_online: "عبر الإنترنت",
    payment_wallet: "محفظة",

    cart_add: "إضافة",
    cart_increase_qty: "زيادة الكمية",
    cart_decrease_qty: "إنقاص الكمية",
    cart_remove: "إزالة",
    cart_items_count: "{count} عنصر",
    cart_clear: "إفراغ",
    cart_clear_confirm: "اضغط مرة أخرى للتأكيد",
    cart_checkout: "إتمام الطلب",
    cart_open_lines: "فتح قائمة السلة",
    cart_close_lines: "إغلاق قائمة السلة",
    cart_removed: "تمت إزالة «{name}» من السلة",
    cart_remove_item: "إزالة العنصر",
    cart_empty_toast: "سلة التسوق فارغة",
    cart_empty_short: "سلة التسوق فارغة.",

    menu_option_required_badge: "مطلوب",
    cart_add_with_price: "{label} · {price}",
    cart_option_required_notice: "يرجى اختيار «{group}»",
    cart_selection_line: "{group}: {option}",

    checkout_title: "إتمام الطلب",
    checkout_cart_title: "سلة التسوق",
    checkout_total: "الإجمالي",
    checkout_order_type: "نوع الطلب",
    checkout_name: "اسمك",
    checkout_name_placeholder: "مثلاً علي حسن",
    checkout_table: "رقم الطاولة",
    checkout_table_placeholder: "مثلاً ٥",
    checkout_phone: "رقم الهاتف",
    checkout_notes: "ملاحظة",
    checkout_notes_placeholder: "مثلاً بدون بصل",
    checkout_discount_code: "رمز الخصم",
    checkout_discount_code_placeholder: "مثلاً AVID10",
    checkout_discount: "الخصم",
    checkout_subtotal: "إجمالي العناصر",
    checkout_service_charge: "رسوم الخدمة",
    checkout_tax: "الضريبة",
    checkout_tip: "البقشيش",
    checkout_tip_placeholder: "مثلاً ٥٠٠٠",
    checkout_empty_hint: "أضف عنصراً واحداً على الأقل من القائمة إلى السلة قبل تقديم الطلب.",
    checkout_submit: "تأكيد الطلب ({type})",
    checkout_success_title: "تم تسجيل طلبك",
    checkout_success_body:
      "تم تسجيل طلبك. احتفظ بهذا الرقم حتى تتمكن من متابعة الطلب.",
    checkout_tracking_token: "رمز التتبع (للمتابعة من جهاز آخر)",
    checkout_success_toast: "تم تسجيل الطلب",
    checkout_failed_toast: "لم يتم تسجيل الطلب",
    checkout_loading: "جارٍ التحميل...",
    checkout_required_option_missing:
      "يوجد خيار مطلوب غير محدد؛ يرجى مراجعة اختياراتك",
    checkout_invalid_option_selection:
      "بعض الخيارات غير صالحة؛ يرجى الاختيار مرة أخرى",

    payment_callback_title: "نتيجة الدفع",
    payment_callback_verifying: "جارٍ تأكيد الدفع...",
    payment_callback_invalid:
      "لم تُعرض معلومات الدفع في هذه الصفحة. إذا خُصم مبلغ من حسابك، تحقق من حالة الطلب في صفحة طلباتك.",
    payment_callback_retry: "إعادة المحاولة",
    payment_callback_back: "العودة إلى طلباتي",
    payment_callback_failed: "فشل الدفع.",
    payment_verify_error_conflict:
      "تغيّرت حالة هذا الدفع؛ يرجى مراجعة الطلب مرة أخرى.",
    payment_verify_error_gateway:
      "لم تؤكد البوابة الدفع؛ حاول مرة أخرى بعد قليل.",
    payment_verify_error_unavailable:
      "الدفع الإلكتروني غير مفعّل على هذا الخادم.",
    payment_verify_error_auth:
      "سجّل الدخول مرة أخرى للتحقق من هذا الدفع.",
    payment_verify_error_unknown: "لم يتم تأكيد الدفع؛ حاول مرة أخرى.",
    payment_result_title: "نتيجة الدفع",
    payment_result_paid_title: "تم الدفع بنجاح",
    payment_result_paid_body: "تم تسجيل المبلغ على طلبك.",
    payment_result_failed_title: "لم يتم الدفع",
    payment_result_failed_body:
      "إذا خُصم مبلغ من حسابك، تحقق من حالة الطلب بعد قليل أو حاول مرة أخرى.",
    payment_result_order_id: "معرّف الطلب",
    payment_result_orders: "طلباتي",
    payment_result_home: "العودة إلى الرئيسية",

    orders_my: "طلباتي",
    orders_loading: "جارٍ تحميل الطلبات...",
    orders_number_label: "رقم الطلب",
    orders_recorded_at: "تم التسجيل {relative} — {absolute}",
    orders_remove: "إزالة من القائمة",
    orders_empty_short: "لم تقم بأي طلب حتى الآن",
    orders_empty_body:
      "تُحفظ هنا الطلبات التي تم تقديمها من هذا المتصفح حتى تتمكن من متابعتها.",
    orders_list_subtitle: "الطلبات التي تم تقديمها من هذا المتصفح",
    orders_remove_note: "إزالة الطلب من هذه القائمة لا تلغي الطلب في المطعم.",
    orders_track_note:
      "يظهر رابط المتابعة فقط عند تقديم الطلب ولا يُحفظ لأسباب أمنية.",

    track_order: "متابعة الطلب",
    track_loading: "جارٍ تحميل حالة الطلب...",
    track_not_found_title: "لم يتم العثور على الطلب",
    track_not_found_body: "رابط المتابعة غير صالح أو الرمز غير صحيح.",
    track_current_status: "الحالة الحالية: {status}",
    track_current_status_badge: "الحالية",
    track_timeline_title: "مراحل الطلب",
    track_next_step: "الخطوة التالية: {status}",
    track_timeline_step_at: "وقت الإنجاز: {date}",
    track_cancelled_notice: "تم إلغاء هذا الطلب.",
    track_items_title: "عناصر الطلب",
    track_discount_code_line: "رمز الخصم: {code}",
    track_order_type_line: "نوع الطلب: {type}",
    track_table_suffix: " — الطاولة {table}",
    track_customer_line: "تم تقديم الطلب بواسطة: {name}",
    track_note_line: "ملاحظتك: {note}",
    track_created_at_line: "وقت تقديم الطلب: {date}",
    track_eta_line: "وقت التحضير التقريبي: {minutes} دقيقة",
    track_last_updated_line: "آخر تحديث للحالة: {relative}",
    track_error_connection_title: "تعذر الاتصال",
    track_error_connection_body:
      "يرجى التحقق من اتصالك بالإنترنت والمحاولة مرة أخرى.",
    track_error_temporary_title: "خطأ مؤقت في الخادم",
    track_error_temporary_body: "حدثت مشكلة مؤقتة؛ يرجى المحاولة بعد قليل.",
    track_cancel_title: "إلغاء الطلب",
    track_cancel_reason_label: "سبب الإلغاء (اختياري)",
    track_cancel_reason_placeholder: "مثلاً تم تقديم الطلب عن طريق الخطأ",
    track_cancel_confirm: "نعم، إلغاء الطلب",
    track_cancel_unavailable: "لم يعد من الممكن إلغاء الطلب في هذه المرحلة.",
    track_cancel_success_toast: "تم إلغاء الطلب",
    track_cancel_failed_toast: "لم يتم إلغاء الطلب",
    track_receipt_title: "إيصال الطلب",
    track_print_receipt: "طباعة الإيصال",

    rating_summary: "{average} من ٥ · {count} تقييم",
    rating_no_ratings: "لا توجد تقييمات بعد",
    rating_your_rating: "تقييمك",
    rating_star_option: "تقييم {stars}",
    rating_comment_label: "رأيك",
    rating_comment_placeholder: "مثلاً الطعم كان ممتازاً",
    rating_submit: "إرسال التقييم",
    rating_load_failed_toast: "تعذّر تحميل التقييمات",
    rating_saved_toast: "تم حفظ تقييمك",
    rating_failed_toast: "تعذّر حفظ التقييم",
    rating_loading: "جارٍ تحميل التقييمات...",
    rating_stars_invalid: "يجب أن يكون التقييم بين ١ و ٥",
    rating_comment_too_long: "يجب ألا يتجاوز الرأي ٥٠٠ حرف",

    reco_title: "مختاراتنا لك",
    reco_reason_morning_combo: "تركيبة الصباح المقترحة",
    reco_reason_evening_drink: "مشروب المساء المقترح",
    reco_reason_history_repeat: "بناءً على ما شاهدته",
    reco_add_aria: "أضف {name} إلى السلة",
    reco_added_notice: "تمت إضافة «{name}» إلى السلة",
    reco_choose_options: "اختر الخيارات",
    reco_choose_options_aria: "اختر الخيارات — {name}",

    complaint_title: "تقديم شكوى",
    complaint_subtitle:
      "ملاحظاتك حول القائمة {slug} مهمة لنا؛ اكتب المشكلة حتى نتابعها.",
    complaint_loading: "جارٍ التحميل...",
    complaint_type_label: "نوع الشكوى",
    complaint_type_placeholder: "اختر نوع الشكوى",
    complaint_type_food_quality: "جودة الطعام",
    complaint_type_service: "الخدمة",
    complaint_type_hygiene: "النظافة",
    complaint_type_delivery: "التوصيل",
    complaint_type_other: "أخرى",
    complaint_text_label: "نص الشكوى",
    complaint_text_placeholder: "يرجى وصف المشكلة بالتفصيل (10 أحرف على الأقل)...",
    complaint_text_max: "الحد الأقصى 2000 حرف",
    complaint_contact_label: "وسيلة التواصل",
    complaint_contact_placeholder: "رقم الهاتف أو البريد (اختياري)",
    complaint_order_id_label: "رقم تتبع الطلب",
    complaint_order_id_placeholder: "اختياري — في حال الارتباط بطلب",
    complaint_submit: "تقديم الشكوى",
    complaint_success_title: "تم تقديم شكواك",
    complaint_success_body: "شكراً لمشاركة ملاحظاتك. سنُعلمك بالنتيجة هنا.",
    complaint_success_again: "تقديم شكوى أخرى",
    complaint_menu_link: "تقديم شكوى",
    complaint_lookup_title: "متابعة الشكوى",
    complaint_lookup_loading: "جارٍ تحميل حالة الشكوى...",
    complaint_lookup_not_found_title: "الشكوى غير موجودة",
    complaint_lookup_not_found_body:
      "هذا الرابط غير صالح أو تم حذف الشكوى. يرجى التحقق من الرابط.",
    complaint_lookup_error_title: "خطأ في تحميل الشكوى",
    complaint_lookup_error_body: "تحقق من اتصالك بالإنترنت وحاول مرة أخرى.",
    complaint_lookup_status: "حالة الشكوى",
    complaint_lookup_created_at: "أُرسلت في {date}",
    complaint_lookup_reply_title: "رد فريق الدعم",
    complaint_lookup_no_reply: "لم يتم تسجيل أي رد بعد",
    complaint_lookup_replied_at: "تم الرد في {date}",
    complaint_lookup_token_title: "رابط متابعة شكواك",
    complaint_lookup_token_body:
      "استخدم هذا الرابط لمعرفة حالة الشكوى والرد عليها. احفظه في مكان آمن.",
    complaint_lookup_token_warning:
      "يُعرض هذا الرابط مرة واحدة فقط ولا يمكن استعادته.",
    complaint_copy_lookup_link: "نسخ الرابط",
    complaint_lookup_link_copied: "تم نسخ رابط المتابعة",
    complaint_lookup_copy_failed: "تعذر نسخ الرابط؛ يرجى تحديده يدويًا",
    complaint_open_lookup: "فتح صفحة المتابعة",
    complaint_status_new: "جديدة",
    complaint_status_in_review: "قيد المراجعة",
    complaint_status_resolved: "تمت المعالجة",
    complaint_status_rejected: "مرفوضة",

    common_optional: "(اختياري)",
    common_back_home: "العودة إلى الرئيسية",
    common_back_to_menu: "العودة إلى القائمة",
    common_retry: "إعادة المحاولة",
    common_cancel: "تراجع",
    common_select: "اختر",
    common_please_wait: "يرجى الانتظار...",

    checkout_type_required: "يرجى اختيار نوع الطلب",
    checkout_table_too_long: "رقم الطاولة طويل جدًا",
    checkout_name_min: "يجب أن يكون الاسم حرفين على الأقل",
    checkout_name_too_long: "الاسم طويل جدًا",
    checkout_phone_invalid: "رقم الجوال غير صالح (مثل 09123456789)",
    checkout_notes_too_long: "الملاحظة طويلة جدًا",
    checkout_discount_code_too_long: "رمز الخصم طويل جدًا",
    checkout_table_required: "رقم الطاولة مطلوب لطلبات داخل المطعم",
    checkout_tip_invalid: "مبلغ البقشيش غير صالح",
    track_cancel_reason_too_long: "السبب طويل جدًا",

    order_status_pending: "في انتظار التأكيد",
    order_status_confirmed: "تم التأكيد",
    order_status_preparing: "قيد التحضير",
    order_status_ready: "جاهز",
    order_status_served: "تم التقديم",
    order_status_completed: "مكتمل",
    order_status_cancelled: "ملغى",
    order_type_dine_in: "داخل المطعم",
    order_type_takeaway: "سفري",
    order_type_delivery: "توصيل",
  },

  tr: {
    menu_search_placeholder: "Yemeklerde ara...",
    menu_search_placeholder_short: "Ara...",
    menu_search_aria: "Menü öğelerinde ara",
    menu_categories_aria: "Kategoriler",
    menu_category_filter_aria: "Kategori filtresi",
    menu_all_categories: "Tümü",
    menu_no_results: "Hiçbir şey bulunamadı.",
    menu_empty: "Bu menüye henüz hiçbir ürün eklenmedi.",
    menu_items_count: "{count} ürün",
    menu_categories_count: "{count} kategori",
    menu_ordering_disabled: "Bu menüde çevrimiçi sipariş kapalı.",
    menu_unavailable: "Tükendi",
    menu_digital_menu: "Dijital menü",
    menu_footer_classic: "{name} — siparişinizi kasada verin",
    menu_footer_midnight: "{name} — farklı bir deneyim",
    menu_footer_garden: "{name} — sıra beklemeden online sipariş",
    menu_footer_ocean: "{name} — denizden taze siparişler",
    menu_footer_blossom: "{name} — her an bir tatlılık",
    menu_footer_sunset: "{name} — gün batımı gibi sıcak ve lezzetli",
    menu_page_title: "{name} | Avid dijital menüsü",
    menu_not_found_title: "Menü bulunamadı",
    menu_not_found_body:
      "Girdiğiniz adres geçerli değil veya menü kaldırılmış. Lütfen adresi kontrol edin ya da restorandan yeni bir bağlantı isteyin.",
    menu_error_title: "Menü yüklenirken hata oluştu",
    menu_error_body: "İnternet bağlantınızı kontrol edip tekrar deneyin.",
    menu_loading_label: "Menü yükleniyor",
    menu_offline_badge: "Çevrimdışısınız — menünün kaydedilmiş kopyası gösteriliyor",
    menu_working_hours: "Çalışma saatleri",
    menu_payment_methods: "Ödeme yöntemleri",
    day_sat: "Cumartesi",
    day_sun: "Pazar",
    day_mon: "Pazartesi",
    day_tue: "Salı",
    day_wed: "Çarşamba",
    day_thu: "Perşembe",
    day_fri: "Cuma",
    payment_cash: "Nakit",
    payment_card: "Kart",
    payment_online: "Online",
    payment_wallet: "Cüzdan",

    cart_add: "Ekle",
    cart_increase_qty: "Adedi artır",
    cart_decrease_qty: "Adedi azalt",
    cart_remove: "Kaldır",
    cart_items_count: "{count} ürün",
    cart_clear: "Temizle",
    cart_clear_confirm: "Onaylamak için tekrar dokunun",
    cart_checkout: "Ödemeye geç",
    cart_open_lines: "Sepet listesini aç",
    cart_close_lines: "Sepet listesini kapat",
    cart_removed: "«{name}» sepettekten kaldırıldı",
    cart_remove_item: "Ürünü kaldır",
    cart_empty_toast: "Sepetiniz boş",
    cart_empty_short: "Sepetiniz boş.",

    menu_option_required_badge: "Zorunlu",
    cart_add_with_price: "{label} · {price}",
    cart_option_required_notice: "Lütfen «{group}» için bir seçenek belirleyin",
    cart_selection_line: "{group}: {option}",

    checkout_title: "Ödeme",
    checkout_cart_title: "Sepet",
    checkout_total: "Toplam",
    checkout_order_type: "Sipariş türü",
    checkout_name: "Adınız",
    checkout_name_placeholder: "örn. Deniz Yılmaz",
    checkout_table: "Masa numarası",
    checkout_table_placeholder: "örn. 5",
    checkout_phone: "Telefon numarası",
    checkout_notes: "Not",
    checkout_notes_placeholder: "örn. soğansız",
    checkout_discount_code: "İndirim kodu",
    checkout_discount_code_placeholder: "örn. AVID10",
    checkout_discount: "İndirim",
    checkout_subtotal: "Ürün toplamı",
    checkout_service_charge: "Servis ücreti",
    checkout_tax: "Vergi",
    checkout_tip: "Bahşiş",
    checkout_tip_placeholder: "örn. 5000",
    checkout_empty_hint:
      "Siparişi vermeden önce menüden en az bir ürünü sepete ekleyin.",
    checkout_submit: "Siparişi onayla ({type})",
    checkout_success_title: "Siparişiniz alındı",
    checkout_success_body:
      "Siparişiniz alındı. Siparişi takip edebilmek için bu numarayı saklayın.",
    checkout_tracking_token: "Takip anahtarı (başka bir cihazdan takip etmek için)",
    checkout_success_toast: "Sipariş kaydedildi",
    checkout_failed_toast: "Sipariş oluşturulamadı",
    checkout_loading: "Yükleniyor...",
    checkout_required_option_missing:
      "Zorunlu bir seçenek eksik; lütfen seçimlerinizi gözden geçirin",
    checkout_invalid_option_selection:
      "Bazı seçimler geçersiz; lütfen yeniden seçin",

    payment_callback_title: "Ödeme sonucu",
    payment_callback_verifying: "Ödeme doğrulanıyor...",
    payment_callback_invalid:
      "Bu sayfada ödeme bilgisi bulunamadı. Hesabınızdan tutar çekildiyse sipariş durumunu siparişler sayfanızdan kontrol edin.",
    payment_callback_retry: "Tekrar dene",
    payment_callback_back: "Siparişlerime dön",
    payment_callback_failed: "Ödeme başarısız oldu.",
    payment_verify_error_conflict:
      "Bu ödemenin durumu değişti; lütfen siparişi yeniden kontrol edin.",
    payment_verify_error_gateway:
      "Ödeme geçidi ödemeyi doğrulayamadı; birazdan tekrar deneyin.",
    payment_verify_error_unavailable:
      "Bu sunucuda çevrimiçi ödeme etkin değil.",
    payment_verify_error_auth:
      "Bu ödemeyi kontrol etmek için yeniden giriş yapın.",
    payment_verify_error_unknown:
      "Ödeme doğrulanamadı; lütfen tekrar deneyin.",
    payment_result_title: "Ödeme sonucu",
    payment_result_paid_title: "Ödeme tamamlandı",
    payment_result_paid_body: "Tutar siparişinize işlendi.",
    payment_result_failed_title: "Ödeme gerçekleşmedi",
    payment_result_failed_body:
      "Hesabınızdan tutar çekildiyse birazdan sipariş durumunu kontrol edin veya tekrar deneyin.",
    payment_result_order_id: "Sipariş kimliği",
    payment_result_orders: "Siparişlerim",
    payment_result_home: "Ana sayfaya dön",

    orders_my: "Siparişlerim",
    orders_loading: "Siparişler yükleniyor...",
    orders_number_label: "Sipariş numarası",
    orders_recorded_at: "{relative} tarihinde verildi — {absolute}",
    orders_remove: "Listeden kaldır",
    orders_empty_short: "Henüz hiçbir sipariş vermediniz",
    orders_empty_body:
      "Bu tarayıcıdan verilen siparişler, takip edebilmeniz için burada saklanır.",
    orders_list_subtitle: "Bu tarayıcıdan verilen siparişler",
    orders_remove_note:
      "Bir siparişi bu listeden kaldırmak, restorandaki siparişi iptal etmez.",
    orders_track_note:
      "Takip bağlantısı yalnızca sipariş verilirken gösterilir ve güvenlik nedeniyle saklanmaz.",

    track_order: "Siparişi takip et",
    track_loading: "Sipariş durumu yükleniyor...",
    track_not_found_title: "Sipariş bulunamadı",
    track_not_found_body: "Takip bağlantısı geçerli değil ya da anahtar hatalı.",
    track_current_status: "Mevcut durum: {status}",
    track_current_status_badge: "Mevcut",
    track_timeline_title: "Sipariş aşamaları",
    track_next_step: "Sonraki adım: {status}",
    track_timeline_step_at: "Tamamlanma: {date}",
    track_cancelled_notice: "Bu sipariş iptal edildi.",
    track_items_title: "Sipariş öğeleri",
    track_discount_code_line: "İndirim kodu: {code}",
    track_order_type_line: "Sipariş türü: {type}",
    track_table_suffix: " — masa {table}",
    track_customer_line: "Siparişi veren: {name}",
    track_note_line: "Notunuz: {note}",
    track_created_at_line: "Sipariş zamanı: {date}",
    track_eta_line: "Tahmini hazırlık süresi: {minutes} dk",
    track_last_updated_line: "Son durum güncellemesi: {relative}",
    track_error_connection_title: "Bağlantı kurulamadı",
    track_error_connection_body:
      "İnternet bağlantınızı kontrol edip tekrar deneyin.",
    track_error_temporary_title: "Geçici sunucu hatası",
    track_error_temporary_body:
      "Geçici bir sorun oluştu; lütfen biraz sonra tekrar deneyin.",
    track_cancel_title: "Siparişi iptal et",
    track_cancel_reason_label: "İptal nedeni (isteğe bağlı)",
    track_cancel_reason_placeholder: "örn. sipariş yanlışlıkla verildi",
    track_cancel_confirm: "Evet, siparişi iptal et",
    track_cancel_unavailable: "Bu aşamada sipariş artık iptal edilemez.",
    track_cancel_success_toast: "Sipariş iptal edildi",
    track_cancel_failed_toast: "Sipariş iptal edilemedi",
    track_receipt_title: "Sipariş fişi",
    track_print_receipt: "Fişi yazdır",

    rating_summary: "5 üzerinden {average} · {count} değerlendirme",
    rating_no_ratings: "Henüz değerlendirme yok",
    rating_your_rating: "Puanınız",
    rating_star_option: "{stars} puan",
    rating_comment_label: "Yorumunuz",
    rating_comment_placeholder: "örn. tadı mükemmeldi",
    rating_submit: "Puanı gönder",
    rating_load_failed_toast: "Puanlar yüklenemedi",
    rating_saved_toast: "Puanınız kaydedildi",
    rating_failed_toast: "Puan kaydedilemedi",
    rating_loading: "Puanlar yükleniyor...",
    rating_stars_invalid: "Puan 1 ile 5 arasında olmalıdır",
    rating_comment_too_long: "Yorum en fazla 500 karakter olabilir",

    reco_title: "Size önerilerimiz",
    reco_reason_morning_combo: "Sabah kombosu önerisi",
    reco_reason_evening_drink: "Akşam içeceği önerisi",
    reco_reason_history_repeat: "Görüntülediklerinize göre",
    reco_add_aria: "{name} ürününü sepete ekle",
    reco_added_notice: "«{name}» sepete eklendi",
    reco_choose_options: "Seçenekleri seç",
    reco_choose_options_aria: "Seçenekleri seç — {name}",

    complaint_title: "Şikayet oluştur",
    complaint_subtitle:
      "{slug} menüsü hakkındaki geri bildiriminiz bizim için önemli; takip edebilmemiz için sorunu yazın.",
    complaint_loading: "Yükleniyor...",
    complaint_type_label: "Şikayet türü",
    complaint_type_placeholder: "Bir şikayet türü seçin",
    complaint_type_food_quality: "Yemek kalitesi",
    complaint_type_service: "Hizmet",
    complaint_type_hygiene: "Hijyen",
    complaint_type_delivery: "Teslimat",
    complaint_type_other: "Diğer",
    complaint_text_label: "Şikayet metni",
    complaint_text_placeholder: "Lütfen sorunu ayrıntılı yazın (en az 10 karakter)...",
    complaint_text_max: "En fazla 2000 karakter",
    complaint_contact_label: "İletişim",
    complaint_contact_placeholder: "Telefon veya e-posta (isteğe bağlı)",
    complaint_order_id_label: "Sipariş takip numarası",
    complaint_order_id_placeholder: "İsteğe bağlı — bir siparişle ilgiliyse",
    complaint_submit: "Şikayeti gönder",
    complaint_success_title: "Şikayetiniz gönderildi",
    complaint_success_body:
      "Geri bildiriminizi paylaştığınız için teşekkürler. Sonucu buradan bildireceğiz.",
    complaint_success_again: "Başka bir şikayet gönder",
    complaint_menu_link: "Şikayet oluştur",
    complaint_lookup_title: "Şikayet takibi",
    complaint_lookup_loading: "Şikayet durumu yükleniyor...",
    complaint_lookup_not_found_title: "Şikayet bulunamadı",
    complaint_lookup_not_found_body:
      "Bu bağlantı geçerli değil veya şikayet kaldırılmış. Lütfen bağlantıyı kontrol edin.",
    complaint_lookup_error_title: "Şikayet yüklenirken hata",
    complaint_lookup_error_body:
      "İnternet bağlantınızı kontrol edip tekrar deneyin.",
    complaint_lookup_status: "Şikayet durumu",
    complaint_lookup_created_at: "{date} tarihinde gönderildi",
    complaint_lookup_reply_title: "Destek ekibinden yanıt",
    complaint_lookup_no_reply: "Henüz bir yanıt kaydedilmedi",
    complaint_lookup_replied_at: "{date} tarihinde yanıtlandı",
    complaint_lookup_token_title: "Şikayet takip bağlantınız",
    complaint_lookup_token_body:
      "Bu bağlantıyla şikayetin durumunu ve yanıtını görebilirsiniz. Güvenli bir yerde saklayın.",
    complaint_lookup_token_warning:
      "Bu bağlantı yalnızca bir kez gösterilir ve geri alınamaz.",
    complaint_copy_lookup_link: "Bağlantıyı kopyala",
    complaint_lookup_link_copied: "Takip bağlantısı kopyalandı",
    complaint_lookup_copy_failed: "Bağlantı kopyalanamadı; lütfen elle seçin",
    complaint_open_lookup: "Takip sayfasını aç",
    complaint_status_new: "Yeni",
    complaint_status_in_review: "İnceleniyor",
    complaint_status_resolved: "Çözüldü",
    complaint_status_rejected: "Reddedildi",

    common_optional: "(isteğe bağlı)",
    common_back_home: "Ana sayfaya dön",
    common_back_to_menu: "Menüye dön",
    common_retry: "Tekrar dene",
    common_cancel: "Vazgeç",
    common_select: "Seçiniz",
    common_please_wait: "Lütfen bekleyin...",

    checkout_type_required: "Bir sipariş türü seçin",
    checkout_table_too_long: "Masa numarası çok uzun",
    checkout_name_min: "Ad en az 2 karakter olmalıdır",
    checkout_name_too_long: "Ad çok uzun",
    checkout_phone_invalid: "Cep numarası geçerli değil (örn. 09123456789)",
    checkout_notes_too_long: "Not çok uzun",
    checkout_discount_code_too_long: "İndirim kodu çok uzun",
    checkout_table_required: "Restoranda siparişler için masa numarası gereklidir",
    checkout_tip_invalid: "Bahşiş tutarı geçerli değil",
    track_cancel_reason_too_long: "Neden çok uzun",

    order_status_pending: "Onay bekleniyor",
    order_status_confirmed: "Onaylandı",
    order_status_preparing: "Hazırlanıyor",
    order_status_ready: "Hazır",
    order_status_served: "Servis edildi",
    order_status_completed: "Tamamlandı",
    order_status_cancelled: "İptal edildi",
    order_type_dine_in: "Restoranda",
    order_type_takeaway: "Gel al",
    order_type_delivery: "Teslimat",
  },
};

/**
 * Strings for `lang`, falling back to Persian.
 *
 * The fallback is deliberate on both ends: a menu whose `lang` is missing, or a
 * stored order from before this feature existed (`localStorage` entries carry
 * whatever `order.lang` held), still has to render — in the language the rest of
 * the app has always used.
 */
export function publicStrings(lang: string | null | undefined): PublicStrings {
  if (!lang) return PUBLIC_STRINGS.fa;
  const found = PUBLIC_STRINGS[lang as keyof typeof PUBLIC_STRINGS];
  return found ?? PUBLIC_STRINGS.fa;
}

/**
 * Replace `{name}` placeholders in a template.
 *
 * The only interpolation used on the public surfaces, and deliberately not a
 * concatenation: word order is not the same across the four languages, so a
 * template with a fixed noun order ("{count} items" vs "{count} عنصر" vs
 * "{count} ürün") is the only way one string covers all four. A placeholder with
 * no matching key is left as-is rather than blanked, so a typo shows up instead
 * of disappearing.
 */
export function formatString(
  template: string,
  values: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined || value === null ? match : String(value);
  });
}

/**
 * The two backend option-validation failures the checkout can hit (HTTP 400,
 * thrown before the stock gate — see `CreatePublicOrderDto.selections`).
 */
export type OptionOrderError =
  | "order.required_option_missing"
  | "order.invalid_option_selection";

/*
 * Match a failed order submit to one of the backend option error keys.
 *
 * WHY SIGNATURES AND NOT CODES: the backend throws a plain
 * `BadRequestException(key)` here, and `AllExceptionsFilter` translates the
 * key into the request language — so the wire `message` is translated text,
 * not the key, and there is no `errors[].code` to read (unlike DTO
 * validation failures). The table below pairs each key with the exact
 * translations the backend ships today (`backend/src/i18n/fa|en/order.json`);
 * if the backend rewords one, this matcher misses and the caller falls back
 * to its generic toast — never to a wrong message. The key itself is matched
 * too, for the case where i18n echoes an unknown key verbatim.
 *
 * PURE BY DESIGN (same as the rest of this module): no React, no `window`.
 * Lives here rather than in `CheckoutClient` because the customer-scope spec
 * forbids hardcoded Persian in that file, and these signatures are Persian.
 */
const OPTION_ERROR_SIGNATURES: Record<OptionOrderError, string[]> = {
  "order.required_option_missing": [
    "order.required_option_missing",
    "انتخاب گزینه برای این گروه الزامی است.",
    "A selection for this option group is required.",
  ],
  "order.invalid_option_selection": [
    "order.invalid_option_selection",
    "گزینه انتخاب‌شده معتبر نیست.",
    "The selected option is invalid.",
  ],
};

function envelopeTexts(err: unknown): string[] {
  const texts: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && value.trim()) texts.push(value);
  };
  if (typeof err === "object" && err !== null) {
    const bare = err as { message?: unknown };
    push(bare.message);
    const nested = (err as { response?: { data?: unknown } }).response?.data;
    if (typeof nested === "object" && nested !== null) {
      push((nested as { message?: unknown }).message);
      const fieldErrors = (nested as { errors?: unknown }).errors;
      if (Array.isArray(fieldErrors)) {
        for (const entry of fieldErrors) {
          if (typeof entry === "object" && entry !== null) {
            push((entry as { code?: unknown }).code);
            push((entry as { message?: unknown }).message);
          }
        }
      }
    }
  }
  return texts;
}

/**
 * Return which backend option error `err` is, or `null` when it is anything
 * else. Accepts both the bare envelope thunks reject with and the axios
 * error wrapper, so callers pass the caught value straight in.
 */
export function matchOptionOrderError(err: unknown): OptionOrderError | null {
  const texts = envelopeTexts(err);
  if (texts.length === 0) return null;
  const keys = Object.keys(OPTION_ERROR_SIGNATURES) as OptionOrderError[];
  for (const key of keys) {
    for (const signature of OPTION_ERROR_SIGNATURES[key]) {
      if (texts.some((text) => text.includes(signature))) return key;
    }
  }
  return null;
}
