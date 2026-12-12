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
}
