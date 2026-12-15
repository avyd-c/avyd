// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Persian (`fa`).
class AppLocalizationsFa extends AppLocalizations {
  AppLocalizationsFa([String locale = 'fa']) : super(locale);

  @override
  String get appTitle => 'آوید';

  @override
  String get splashTagline => 'پنل صاحب کسب‌وکار';

  @override
  String get loginHeading => 'ورود به آوید';

  @override
  String get loginSubtitle => 'برای مدیریت منو، سفارش و انبار وارد شوید';

  @override
  String get phoneLabel => 'شمارهٔ موبایل';

  @override
  String get phoneHint => '09123456789';

  @override
  String get passwordLabel => 'رمز عبور';

  @override
  String get codeLabel => 'کد تأیید';

  @override
  String get actionContinue => 'ادامه';

  @override
  String get actionChangeNumber => 'تغییر شماره';

  @override
  String get actionLogin => 'ورود';

  @override
  String get actionSendCode => 'ارسال کد';

  @override
  String get actionResendCode => 'ارسال دوباره';

  @override
  String get actionRetry => 'تلاش دوباره';

  @override
  String get actionSwitchTheme => 'تغییر تم';

  @override
  String get actionLogout => 'خروج از حساب';

  @override
  String get busy => 'لطفاً صبر کنید…';

  @override
  String resendIn(int seconds) {
    return '$seconds ثانیه دیگر می‌توانید دوباره ارسال کنید';
  }

  @override
  String get errorRequired => 'این فیلد الزامی است';

  @override
  String get errorPhoneInvalid => 'شمارهٔ موبایل معتبر نیست';

  @override
  String get errorCodeInvalid => 'کد تأیید ۶ رقمی است';

  @override
  String get errorPasswordTooShort => 'رمز عبور حداقل ۶ کاراکتر است';

  @override
  String get errorPasswordTooLong => 'رمز عبور حداکثر ۵۰ کاراکتر است';

  @override
  String get errorOffline => 'اتصال اینترنت برقرار نیست';

  @override
  String get errorTimeout => 'سرور در زمان مناسب پاسخ نداد';

  @override
  String get errorUnauthorized => 'نشست شما تمام شده است؛ دوباره وارد شوید';

  @override
  String get errorThrottled =>
      'درخواست‌های زیادی فرستادید؛ کمی بعد دوباره تلاش کنید';

  @override
  String get errorInvalidRequest => 'اطلاعات واردشده درست نیست';

  @override
  String get errorServer => 'خطای سرور؛ بعداً دوباره تلاش کنید';

  @override
  String get errorCancelled => 'درخواست لغو شد';

  @override
  String get errorUnknown => 'خطای ناشناخته';

  @override
  String get errorPlanUpgrade =>
      'برای استفاده از این بخش، پلن اشتراک خود را ارتقا دهید.';

  @override
  String get errorMin => 'مقدار کمتر از حد مجاز است';

  @override
  String get errorMax => 'مقدار بیشتر از حد مجاز است';

  @override
  String get errorMaxLength => 'متن بیش از حد بلند است';

  @override
  String get errorOptionGroupUnknown =>
      'گروه گزینهٔ انتخاب‌شده در این آیتم نیست';

  @override
  String get errorOptionUnknown => 'گزینهٔ انتخاب‌شده در این گروه نیست';

  @override
  String shellGreeting(String name) {
    return 'سلام، $name';
  }

  @override
  String shellBusinessName(String business) {
    return 'کسب‌وکار: $business';
  }

  @override
  String get shellBusinessMissing => 'نام کسب‌وکار هنوز ثبت نشده';

  @override
  String get shellBaseNotice =>
      'این نصب فقط بیس است: هستهٔ شبکه، نشست و تم آماده است و صفحه‌های کسب‌وکار در فاز بعدی می‌آیند.';

  @override
  String get shellSessionTitle => 'نشست';

  @override
  String get shellLastFeedOutcome => 'نتیجهٔ آخرین دور';

  @override
  String get shellLastFeedCheck => 'serverTime آخرین دور';

  @override
  String get shellPollInterval => 'فاصلهٔ پولینگ';

  @override
  String get assistantTitle => 'دستیار آوید';

  @override
  String get assistantTooltipConversations => 'فهرست گفتگوها';

  @override
  String get assistantConversations => 'گفتگوها';

  @override
  String get assistantUntitled => 'گفتگوی بی‌نام';

  @override
  String get assistantEmptyConversations => 'هنوز گفتگویی ندارید';

  @override
  String get assistantNoMessages => 'این گفتگو هنوز پیامی ندارد';

  @override
  String get assistantIntro =>
      'دستیار به منو، سفارش و انبار شما دسترسی دارد. یک سؤال بپرسید تا جواب را با عدد واقعی کسب‌وکارتان بدهد.';

  @override
  String get assistantComposerHint => 'مثلاً: فروش هفت روز گذشته چطور بود؟';

  @override
  String get assistantReplyAuthor => 'دستیار';

  @override
  String assistantMessageCount(int count) {
    return '$count پیام';
  }

  @override
  String get assistantChanges => 'تغییرات';

  @override
  String get assistantActionApproved => 'انجام شد';

  @override
  String get assistantActionRejected => 'رد شد';

  @override
  String get assistantRecipeSuggested => 'ساخت رسپی پیشنهاد می‌شود';

  @override
  String get assistantRecipeNotSuggested => 'ساخت رسپی پیشنهاد نمی‌شود';

  @override
  String get assistantRecipeReason => 'دلیل';

  @override
  String get assistantRecipeBuild => 'ساخت رسپی';

  @override
  String get assistantRecipeAddToInventory => 'به انبار اضافه شود';

  @override
  String get assistantRecipeMissing => 'در انبار موجود نیست';

  @override
  String assistantRecipeInStock(String stock) {
    return 'موجودی: $stock';
  }

  @override
  String get assistantConfirmHint =>
      'با تأیید، این تغییر روی منو و انبار شما اعمال می‌شود.';

  @override
  String get assistantActionFailed =>
      'تأیید ناموفق بود؛ پیشنهاد هنوز اجرا نشده است.';

  @override
  String get assistantActionExpired =>
      'این پیشنهاد منقضی شده است؛ دوباره درخواست دهید.';

  @override
  String assistantActionExpires(String time) {
    return 'این پیشنهاد تا $time معتبر است.';
  }

  @override
  String get assistantConfirmationPhraseHint => 'عبارت تأیید را وارد کنید';

  @override
  String assistantConfirmationPhraseHelp(String phrase) {
    return 'برای اجرا دقیقاً «$phrase» را وارد کنید.';
  }

  @override
  String get assistantDeleteTitle => 'حذف گفتگو؟';

  @override
  String get assistantDeleteBody =>
      'همهٔ پیام‌های این گفتگو برای همیشه حذف می‌شود.';

  @override
  String get actionSend => 'ارسال';

  @override
  String get actionNewChat => 'گفتگوی جدید';

  @override
  String get actionDelete => 'حذف';

  @override
  String get actionConfirm => 'تأیید';

  @override
  String get actionCancel => 'انصراف';

  @override
  String get actionRefresh => 'تازه‌کردن';

  @override
  String get actionDismissNotice => 'بستن پیام';

  @override
  String get ordersTitle => 'سفارش‌ها';

  @override
  String get ordersToday => 'سفارش‌های امروز';

  @override
  String get ordersActive => 'فعال';

  @override
  String get ordersEmpty => 'سفارشی پیدا نشد';

  @override
  String get ordersLoading => 'در حال دریافت سفارش‌ها...';

  @override
  String get ordersLoadMore => 'بارگذاری سفارش‌های بیشتر';

  @override
  String get ordersLoadingMore => 'در حال بارگذاری سفارش‌های بیشتر...';

  @override
  String get ordersEndOfList => 'همهٔ سفارش‌ها نمایش داده شد';

  @override
  String get ordersSearchHint => 'جستجو با شماره، نام یا میز...';

  @override
  String get ordersAll => 'همه';

  @override
  String get ordersFilterStatus => 'وضعیت';

  @override
  String get ordersFilterType => 'نوع';

  @override
  String get ordersNewOrder => 'سفارش تازه';

  @override
  String get ordersTools => 'ابزارها';

  @override
  String get ordersDetail => 'جزئیات سفارش';

  @override
  String get ordersCustomer => 'مشتری';

  @override
  String get ordersItems => 'آیتم‌ها';

  @override
  String get ordersTotal => 'مبلغ کل';

  @override
  String get ordersHistory => 'تاریخچه وضعیت';

  @override
  String get ordersCancelReason => 'دلیل لغو';

  @override
  String get ordersNotes => 'یادداشت';

  @override
  String get ordersCancelTitle => 'لغو سفارش؟';

  @override
  String get ordersCancelBody => 'این سفارش لغو شود؟ این عمل قابل بازگشت نیست.';

  @override
  String get ordersCancelReasonHint => 'دلیل لغو (اختیاری، حداکثر ۵۰۰ کاراکتر)';

  @override
  String get ordersConfirmCancel => 'بله، لغو کن';

  @override
  String ordersNewArrived(String number) {
    return 'سفارش جدید ثبت شد: $number';
  }

  @override
  String get ordersOffline =>
      'اتصال قطع است؛ تلاش مجدد خودکار ادامه دارد. «تلاش دوباره» را برای یک دور فوری بزنید.';

  @override
  String ordersFromTable(String table) {
    return 'میز $table';
  }

  @override
  String get navOrders => 'سفارش‌ها';

  @override
  String get navAssistant => 'دستیار';

  @override
  String get orderStatusPending => 'در انتظار تایید';

  @override
  String get orderStatusConfirmed => 'تایید شده';

  @override
  String get orderStatusPreparing => 'در حال آماده‌سازی';

  @override
  String get orderStatusReady => 'آماده';

  @override
  String get orderStatusServed => 'سرو شد';

  @override
  String get orderStatusCompleted => 'تکمیل شد';

  @override
  String get orderStatusCancelled => 'لغو شد';

  @override
  String get orderTypeDineIn => 'حضوری';

  @override
  String get orderTypeTakeaway => 'بیرون‌بر';

  @override
  String get orderTypeDelivery => 'ارسال';

  @override
  String get orderActionConfirmed => 'تایید سفارش';

  @override
  String get orderActionPreparing => 'شروع آماده‌سازی';

  @override
  String get orderActionReady => 'اعلام آمادگی';

  @override
  String get orderActionServed => 'ثبت سرو';

  @override
  String get orderActionCompleted => 'تکمیل سفارش';

  @override
  String get orderActionCancelled => 'لغو سفارش';

  @override
  String get navDebts => 'بدهی‌ها';

  @override
  String get debtsTitle => 'بدهی مشتریان';

  @override
  String get debtsSearchHint => 'جستجو با نام، شماره یا شمارهٔ سفارش…';

  @override
  String get debtsLoading => 'در حال دریافت بدهی‌ها…';

  @override
  String get debtsEmpty => 'بدهی‌ای پیدا نشد';

  @override
  String get debtsEmptyBody =>
      'با ثبت سفارش نسیه، بدهی مشتری اینجا جمع می‌شود.';

  @override
  String get debtsLoadMore => 'بارگذاری بدهی‌های بیشتر';

  @override
  String get debtsLoadingMore => 'در حال بارگذاری بدهی‌های بیشتر…';

  @override
  String get debtsEndOfList => 'همهٔ بدهی‌ها نمایش داده شد';

  @override
  String get debtsSummaryCount => 'تعداد بدهی‌ها';

  @override
  String get debtsSummaryPaid => 'پرداخت‌شده';

  @override
  String get debtsSummaryBalance => 'مانده';

  @override
  String get debtsBalance => 'مانده بدهی';

  @override
  String get debtsTotal => 'مبلغ کل';

  @override
  String get debtsPaid => 'پرداخت‌شده';

  @override
  String get debtsPhone => 'شمارهٔ تماس';

  @override
  String get debtsOrderNumber => 'شمارهٔ سفارش';

  @override
  String get debtsDetailTitle => 'جزئیات بدهی';

  @override
  String get debtsDetailLoadFailedBody =>
      'دریافت جزئیات این بدهی ناموفق بود؛ دوباره تلاش کنید.';

  @override
  String get debtsViewOrder => 'مشاهدهٔ سفارش';

  @override
  String get debtsHistory => 'تاریخچهٔ سفارش';

  @override
  String get debtsSettleTitle => 'تسویه حساب';

  @override
  String get debtsSettleAmountLabel => 'مبلغ تسویه (تومان)';

  @override
  String get debtsSettleAmountHint => 'مثلاً ۲۰۰۰۰۰';

  @override
  String get debtsSettleAction => 'ثبت تسویه';

  @override
  String get debtsSettleConfirmTitle => 'تأیید تسویه';

  @override
  String debtsSettleConfirmBody(String amount, String customer) {
    return '$amount از بدهی $customer تسویه شود؟';
  }

  @override
  String get debtsSettleSuccess => 'تسویه ثبت شد';

  @override
  String get debtsSettledFully => 'این بدهی تسویه شده است';

  @override
  String get debtsAccessDeniedTitle => 'دسترسی به بدهی‌ها ندارید';

  @override
  String get debtsAccessDeniedBody =>
      'این بخش برای حساب شما مجاز نیست. اگر کارمند هستید، از مالک بخواهید دسترسی بدهی‌ها را بدهد؛ اگر پلن شما این قابلیت را ندارد، اشتراک را ارتقا دهید.';

  @override
  String get debtsNotFound => 'این بدهی پیدا نشد';

  @override
  String get debtsNotFoundBody => 'ممکن است تسویه شده یا سفارشش لغو شده باشد.';

  @override
  String get debtsOffline =>
      'اتصال اینترنت برقرار نیست؛ پس از برقراری اتصال دوباره تلاش کنید.';

  @override
  String get debtsAmountRequired => 'مبلغ را وارد کنید';

  @override
  String get debtsAmountInvalid => 'مبلغ معتبر نیست';

  @override
  String get debtsAmountPositive => 'مبلغ باید بیشتر از صفر باشد';

  @override
  String get debtsAmountExceeds => 'مبلغ بیشتر از مانده بدهی است';

  @override
  String get debtsAmountTooLarge => 'حداکثر مبلغ هر تسویه یک میلیارد تومان است';

  @override
  String get manualOrderAction => 'سفارش دستی';

  @override
  String get manualOrderTitle => 'سفارش دستی';

  @override
  String get manualOrderMenu => 'منو';

  @override
  String get manualOrderMenusEmpty => 'هنوز منویی نساخته‌اید';

  @override
  String get manualOrderMenusEmptyBody =>
      'اول از پنل وب منو بسازید؛ بعد آیتم‌ها اینجا می‌آیند.';

  @override
  String get manualOrderMenuEmpty => 'این منو آیتمی ندارد';

  @override
  String get manualOrderMenuEmptyBody =>
      'آیتم‌ها را از پنل وب اضافه کنید و دوباره تلاش کنید.';

  @override
  String get manualOrderNoMatchingItems => 'آیتمی با این نام پیدا نشد';

  @override
  String get manualOrderSearchHint => 'جستجوی آیتم…';

  @override
  String get manualOrderItems => 'آیتم‌های سفارش';

  @override
  String get manualOrderNoLines => 'هنوز آیتمی انتخاب نشده است';

  @override
  String get manualOrderOptionGroups => 'گزینه‌دار';

  @override
  String get manualOrderRequired => 'اجباری';

  @override
  String get manualOrderAdd => 'افزودن';

  @override
  String get manualOrderUnavailable => 'ناموجود';

  @override
  String get manualOrderUnknownItem => 'آیتم حذف‌شده';

  @override
  String get manualOrderEstimatedTotal => 'مبلغ تقریبی';

  @override
  String get manualOrderDecrease => 'کم کردن';

  @override
  String get manualOrderIncrease => 'افزایش';

  @override
  String get manualOrderRemove => 'حذف خط';

  @override
  String get manualOrderCustomerName => 'نام مشتری';

  @override
  String get manualOrderCustomerPhone => 'شمارهٔ تماس (اختیاری)';

  @override
  String get manualOrderCustomerPhoneCredit => 'شمارهٔ تماس (برای نسیه اجباری)';

  @override
  String get manualOrderType => 'نوع سفارش';

  @override
  String get manualOrderTable => 'شمارهٔ میز';

  @override
  String get manualOrderNotes => 'یادداشت (اختیاری)';

  @override
  String get manualOrderPayment => 'روش پرداخت';

  @override
  String get manualOrderPaymentCash => 'نقدی';

  @override
  String get manualOrderPaymentCard => 'کارت';

  @override
  String get manualOrderPaymentCredit => 'نسیه';

  @override
  String get manualOrderSubmit => 'ثبت سفارش';

  @override
  String get manualOrderSubmitting => 'در حال ثبت…';

  @override
  String manualOrderSuccess(String number) {
    return 'سفارش $number ثبت شد';
  }

  @override
  String get navMenu => 'منو';

  @override
  String get menuTitle => 'منوها';

  @override
  String get menuDetailTitle => 'جزئیات منو';

  @override
  String get menuItemDetailTitle => 'جزئیات آیتم';

  @override
  String get menuDetailLoading => 'در حال دریافت منو…';

  @override
  String get menuItemLoading => 'در حال دریافت آیتم…';

  @override
  String get menuLoadFailed => 'دریافت منوها ناموفق بود';

  @override
  String get menuDetailLoadFailed => 'دریافت این منو ناموفق بود';

  @override
  String get menuItemLoadFailed => 'دریافت این آیتم ناموفق بود';

  @override
  String get menuEmpty => 'هنوز منویی ندارید';

  @override
  String get menuEmptyBody =>
      'اول از پنل وب منو بسازید؛ بعد دسته‌ها و آیتم‌ها اینجا می‌آیند.';

  @override
  String get menuDetailEmpty => 'این منو آیتمی ندارد';

  @override
  String get menuDetailEmptyBody =>
      'با دکمهٔ «آیتم تازه» اولین آیتم را بسازید.';

  @override
  String get menuItemNotFound => 'این آیتم در منو پیدا نشد';

  @override
  String get menuItemNotFoundBody =>
      'ممکن است حذف شده باشد؛ با تلاش دوباره منو تازه می‌شود.';

  @override
  String menuCategoriesCount(String count) {
    return '$count دسته';
  }

  @override
  String menuItemsCount(String count) {
    return '$count آیتم';
  }

  @override
  String get menuItemPrice => 'قیمت';

  @override
  String get menuItemAvailable => 'موجود';

  @override
  String get menuItemUnavailable => 'ناموجود';

  @override
  String get menuItemDescription => 'توضیحات';

  @override
  String get menuItemOptions => 'گروه‌های گزینه';

  @override
  String get menuItemNoOptions => 'این آیتم گروه گزینه ندارد';

  @override
  String get menuRequiredOption => 'اجباری';

  @override
  String get menuEditOpen => 'ویرایش آیتم';

  @override
  String get menuEditTitle => 'ویرایش آیتم منو';

  @override
  String menuEditTitleNamed(String name) {
    return 'ویرایش «$name»';
  }

  @override
  String get menuEditLoading => 'در حال دریافت آیتم برای ویرایش…';

  @override
  String get menuEditLoadFailed => 'دریافت این آیتم برای ویرایش ناموفق بود';

  @override
  String get menuEditNotFound => 'این آیتم دیگر در منو نیست';

  @override
  String get menuEditNotFoundBody =>
      'ممکن است از پنل وب حذف شده باشد؛ به منو برگردید.';

  @override
  String get menuEditPriceLabel => 'قیمت (تومان)';

  @override
  String get menuEditPriceHint => 'مثلاً 50000';

  @override
  String get menuEditDescriptionLabel => 'توضیحات';

  @override
  String get menuEditAvailableLabel => 'موجود برای سفارش';

  @override
  String get menuEditAvailableHint =>
      'ناموجود هم در منو دیده می‌شود ولی قابل سفارش نیست.';

  @override
  String get menuEditUnpublished => 'منتشرنشده';

  @override
  String get menuEditUnpublishedBody =>
      'این تغییرات فقط روی گوشی شماست؛ تا «انتشار» روی منو اعمال نمی‌شود.';

  @override
  String menuEditPendingCount(String count) {
    return '$count تغییر منتشرنشده';
  }

  @override
  String get menuEditDiffTitle => 'تغییرات در انتظار انتشار';

  @override
  String menuEditDiffPrice(String from, String to) {
    return 'قیمت: از $from به $to';
  }

  @override
  String menuEditDiffDescription(String from, String to) {
    return 'توضیحات: از $from به $to';
  }

  @override
  String menuEditDiffAvailable(String from, String to) {
    return 'موجودی: از $from به $to';
  }

  @override
  String get menuEditFieldPrice => 'قیمت';

  @override
  String get menuEditFieldDescription => 'توضیحات';

  @override
  String get menuEditFieldAvailable => 'موجودی';

  @override
  String get menuEditEmptyValue => '—';

  @override
  String get menuEditPublish => 'انتشار تغییرات';

  @override
  String get menuEditPublishing => 'در حال انتشار…';

  @override
  String get menuEditRevert => 'دور انداختن تغییرات';

  @override
  String get menuEditPublished => 'تغییرات منتشر شد';

  @override
  String get menuEditNoChanges => 'تغییری برای انتشار نیست';

  @override
  String get menuEditConflictTitle => 'این آیتم از جای دیگری تغییر کرده';

  @override
  String menuEditConflictBody(String fields) {
    return 'نسخهٔ روی سرور با نسخه‌ای که باز کردید فرق دارد ($fields). برای اینکه تغییرات پنل وب را پاک نکنید، اول نسخهٔ سرور را ببینید.';
  }

  @override
  String get menuEditConflictReload => 'دریافت نسخهٔ سرور';

  @override
  String get menuEditConflictDiscard => 'دور انداختن تغییرات من';

  @override
  String get menuEditLeaveTitle => 'تغییرات منتشرنشده را دور بریزیم؟';

  @override
  String get menuEditLeaveBody =>
      'این تغییرات هنوز روی سرور نرفته‌اند و با خروج از بین می‌روند.';

  @override
  String get menuEditLeaveStay => 'ادامهٔ ویرایش';

  @override
  String get menuEditLeaveDiscard => 'دور انداختن و خروج';

  @override
  String get menuEditErrorPrice => 'قیمت معتبر نیست';

  @override
  String get menuEditErrorForm => 'درخواست ویرایش پذیرفته نشد';

  @override
  String get menuItemCreateAction => 'آیتم تازه';

  @override
  String get menuItemCreateTitle => 'ساخت آیتم منو';

  @override
  String menuItemCreateTitleNamed(String name) {
    return 'آیتم تازه در «$name»';
  }

  @override
  String get menuItemCreateLoading => 'در حال دریافت دسته‌های منو…';

  @override
  String get menuItemCreateLoadFailed =>
      'دریافت این منو برای ساخت آیتم ناموفق بود';

  @override
  String get menuItemCreateNoCategories => 'این منو هنوز دسته‌ای ندارد';

  @override
  String get menuItemCreateNoCategoriesBody =>
      'هر آیتم باید در یک دسته باشد؛ اول یک دسته بسازید.';

  @override
  String get menuItemCreateCategoryLabel => 'دسته';

  @override
  String get menuItemCreateNameLabel => 'نام آیتم';

  @override
  String get menuItemCreateNameHint => 'مثلاً پیتزا پپرونی';

  @override
  String get menuItemCreateCreated => 'آیتم ساخته شد';

  @override
  String get menuItemCreateInvalidForm =>
      'فرم کامل نیست؛ فیلدهای مشخص‌شده را بررسی کنید';

  @override
  String get menuItemCreateUnpublishedBody =>
      'این آیتم هنوز روی سرور نیست؛ فقط با «ساخت آیتم» به منو اضافه می‌شود.';

  @override
  String menuItemCreateDiffName(String name) {
    return 'نام: $name';
  }

  @override
  String menuItemCreateDiffPrice(String price) {
    return 'قیمت: $price';
  }

  @override
  String menuItemCreateDiffDescription(String description) {
    return 'توضیحات: $description';
  }

  @override
  String menuItemCreateDiffAvailable(String available) {
    return 'وضعیت: $available';
  }

  @override
  String get menuItemCreatePublish => 'ساخت آیتم';

  @override
  String get menuItemCreatePublishing => 'در حال ساخت…';

  @override
  String get menuItemCreateRevert => 'پاک کردن فرم';

  @override
  String get menuCategoryManageAction => 'مدیریت دسته‌ها';

  @override
  String get menuCategoryTitle => 'مدیریت دسته‌ها';

  @override
  String menuCategoryTitleNamed(String name) {
    return 'دسته‌های «$name»';
  }

  @override
  String get menuCategoryLoadFailed => 'دریافت دسته‌های این منو ناموفق بود';

  @override
  String get menuCategoryLoading => 'در حال دریافت دسته‌ها…';

  @override
  String menuCategoryListTitle(String count) {
    return 'دسته‌های منو ($count)';
  }

  @override
  String get menuCategoryEmpty => 'هنوز دسته‌ای ندارید';

  @override
  String get menuCategoryEmptyBody =>
      'اولین دسته را از فرم بالا بسازید تا آیتم‌ها به آن اضافه شوند.';

  @override
  String get menuCategoryNewLabel => 'دستهٔ تازه';

  @override
  String menuCategoryRenameTitle(String name) {
    return 'تغییر نام «$name»';
  }

  @override
  String get menuCategoryNameLabel => 'نام دسته';

  @override
  String get menuCategoryNewHint => 'مثلاً نوشیدنی';

  @override
  String get menuCategoryUnpublishedBody =>
      'این تغییر فقط روی گوشی شماست؛ تا انتشار روی منو اعمال نمی‌شود.';

  @override
  String get menuCategorySave => 'ذخیرهٔ نام';

  @override
  String get menuCategorySaving => 'در حال ذخیره…';

  @override
  String get menuCategoryCreate => 'ساخت دسته';

  @override
  String get menuCategoryCreating => 'در حال ساخت…';

  @override
  String get menuCategoryRevert => 'بازگردانی';

  @override
  String get menuCategoryCreated => 'دسته ساخته شد';

  @override
  String get menuCategoryRenamed => 'نام دسته ذخیره شد';

  @override
  String get menuCategoryInvalidForm => 'فرم کامل نیست؛ نام دسته را بررسی کنید';

  @override
  String menuCategoryDeleteTitle(String name) {
    return 'حذف «$name»؟';
  }

  @override
  String get menuCategoryDeleteBody =>
      'همهٔ آیتم‌های این دسته هم حذف می‌شوند. این عمل قابل بازگشت نیست.';

  @override
  String get menuCategoryDeleteConfirm => 'بله، حذف کن';

  @override
  String get menuCategoryDeleted => 'دسته حذف شد';

  @override
  String get menuCategoryRename => 'تغییر نام';

  @override
  String get menuCategoryDelete => 'حذف دسته';
}
