import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_fa.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'gen/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('fa'),
  ];

  /// No description provided for @appTitle.
  ///
  /// In fa, this message translates to:
  /// **'آوید'**
  String get appTitle;

  /// No description provided for @splashTagline.
  ///
  /// In fa, this message translates to:
  /// **'پنل صاحب کسب‌وکار'**
  String get splashTagline;

  /// No description provided for @loginHeading.
  ///
  /// In fa, this message translates to:
  /// **'ورود به آوید'**
  String get loginHeading;

  /// No description provided for @loginSubtitle.
  ///
  /// In fa, this message translates to:
  /// **'برای مدیریت منو، سفارش و انبار وارد شوید'**
  String get loginSubtitle;

  /// No description provided for @phoneLabel.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ موبایل'**
  String get phoneLabel;

  /// No description provided for @phoneHint.
  ///
  /// In fa, this message translates to:
  /// **'09123456789'**
  String get phoneHint;

  /// No description provided for @passwordLabel.
  ///
  /// In fa, this message translates to:
  /// **'رمز عبور'**
  String get passwordLabel;

  /// No description provided for @codeLabel.
  ///
  /// In fa, this message translates to:
  /// **'کد تأیید'**
  String get codeLabel;

  /// No description provided for @actionContinue.
  ///
  /// In fa, this message translates to:
  /// **'ادامه'**
  String get actionContinue;

  /// No description provided for @actionChangeNumber.
  ///
  /// In fa, this message translates to:
  /// **'تغییر شماره'**
  String get actionChangeNumber;

  /// No description provided for @actionLogin.
  ///
  /// In fa, this message translates to:
  /// **'ورود'**
  String get actionLogin;

  /// No description provided for @actionSendCode.
  ///
  /// In fa, this message translates to:
  /// **'ارسال کد'**
  String get actionSendCode;

  /// No description provided for @actionResendCode.
  ///
  /// In fa, this message translates to:
  /// **'ارسال دوباره'**
  String get actionResendCode;

  /// No description provided for @actionRetry.
  ///
  /// In fa, this message translates to:
  /// **'تلاش دوباره'**
  String get actionRetry;

  /// No description provided for @actionSwitchTheme.
  ///
  /// In fa, this message translates to:
  /// **'تغییر تم'**
  String get actionSwitchTheme;

  /// No description provided for @actionLogout.
  ///
  /// In fa, this message translates to:
  /// **'خروج از حساب'**
  String get actionLogout;

  /// No description provided for @busy.
  ///
  /// In fa, this message translates to:
  /// **'لطفاً صبر کنید…'**
  String get busy;

  /// No description provided for @resendIn.
  ///
  /// In fa, this message translates to:
  /// **'{seconds} ثانیه دیگر می‌توانید دوباره ارسال کنید'**
  String resendIn(int seconds);

  /// No description provided for @errorRequired.
  ///
  /// In fa, this message translates to:
  /// **'این فیلد الزامی است'**
  String get errorRequired;

  /// No description provided for @errorPhoneInvalid.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ موبایل معتبر نیست'**
  String get errorPhoneInvalid;

  /// No description provided for @errorCodeInvalid.
  ///
  /// In fa, this message translates to:
  /// **'کد تأیید ۶ رقمی است'**
  String get errorCodeInvalid;

  /// No description provided for @errorPasswordTooShort.
  ///
  /// In fa, this message translates to:
  /// **'رمز عبور حداقل ۶ کاراکتر است'**
  String get errorPasswordTooShort;

  /// No description provided for @errorPasswordTooLong.
  ///
  /// In fa, this message translates to:
  /// **'رمز عبور حداکثر ۵۰ کاراکتر است'**
  String get errorPasswordTooLong;

  /// No description provided for @errorOffline.
  ///
  /// In fa, this message translates to:
  /// **'اتصال اینترنت برقرار نیست'**
  String get errorOffline;

  /// No description provided for @errorTimeout.
  ///
  /// In fa, this message translates to:
  /// **'سرور در زمان مناسب پاسخ نداد'**
  String get errorTimeout;

  /// No description provided for @errorUnauthorized.
  ///
  /// In fa, this message translates to:
  /// **'نشست شما تمام شده است؛ دوباره وارد شوید'**
  String get errorUnauthorized;

  /// No description provided for @errorThrottled.
  ///
  /// In fa, this message translates to:
  /// **'درخواست‌های زیادی فرستادید؛ کمی بعد دوباره تلاش کنید'**
  String get errorThrottled;

  /// No description provided for @errorInvalidRequest.
  ///
  /// In fa, this message translates to:
  /// **'اطلاعات واردشده درست نیست'**
  String get errorInvalidRequest;

  /// No description provided for @errorServer.
  ///
  /// In fa, this message translates to:
  /// **'خطای سرور؛ بعداً دوباره تلاش کنید'**
  String get errorServer;

  /// No description provided for @errorCancelled.
  ///
  /// In fa, this message translates to:
  /// **'درخواست لغو شد'**
  String get errorCancelled;

  /// No description provided for @errorUnknown.
  ///
  /// In fa, this message translates to:
  /// **'خطای ناشناخته'**
  String get errorUnknown;

  /// No description provided for @errorPlanUpgrade.
  ///
  /// In fa, this message translates to:
  /// **'برای استفاده از این بخش، پلن اشتراک خود را ارتقا دهید.'**
  String get errorPlanUpgrade;

  /// No description provided for @errorMin.
  ///
  /// In fa, this message translates to:
  /// **'مقدار کمتر از حد مجاز است'**
  String get errorMin;

  /// No description provided for @errorMax.
  ///
  /// In fa, this message translates to:
  /// **'مقدار بیشتر از حد مجاز است'**
  String get errorMax;

  /// No description provided for @errorMaxLength.
  ///
  /// In fa, this message translates to:
  /// **'متن بیش از حد بلند است'**
  String get errorMaxLength;

  /// No description provided for @errorOptionGroupUnknown.
  ///
  /// In fa, this message translates to:
  /// **'گروه گزینهٔ انتخاب‌شده در این آیتم نیست'**
  String get errorOptionGroupUnknown;

  /// No description provided for @errorOptionUnknown.
  ///
  /// In fa, this message translates to:
  /// **'گزینهٔ انتخاب‌شده در این گروه نیست'**
  String get errorOptionUnknown;

  /// No description provided for @shellGreeting.
  ///
  /// In fa, this message translates to:
  /// **'سلام، {name}'**
  String shellGreeting(String name);

  /// No description provided for @shellBusinessName.
  ///
  /// In fa, this message translates to:
  /// **'کسب‌وکار: {business}'**
  String shellBusinessName(String business);

  /// No description provided for @shellBusinessMissing.
  ///
  /// In fa, this message translates to:
  /// **'نام کسب‌وکار هنوز ثبت نشده'**
  String get shellBusinessMissing;

  /// No description provided for @shellBaseNotice.
  ///
  /// In fa, this message translates to:
  /// **'این نصب فقط بیس است: هستهٔ شبکه، نشست و تم آماده است و صفحه‌های کسب‌وکار در فاز بعدی می‌آیند.'**
  String get shellBaseNotice;

  /// No description provided for @shellSessionTitle.
  ///
  /// In fa, this message translates to:
  /// **'نشست'**
  String get shellSessionTitle;

  /// No description provided for @shellLastFeedOutcome.
  ///
  /// In fa, this message translates to:
  /// **'نتیجهٔ آخرین دور'**
  String get shellLastFeedOutcome;

  /// No description provided for @shellLastFeedCheck.
  ///
  /// In fa, this message translates to:
  /// **'serverTime آخرین دور'**
  String get shellLastFeedCheck;

  /// No description provided for @shellPollInterval.
  ///
  /// In fa, this message translates to:
  /// **'فاصلهٔ پولینگ'**
  String get shellPollInterval;

  /// No description provided for @assistantTitle.
  ///
  /// In fa, this message translates to:
  /// **'دستیار آوید'**
  String get assistantTitle;

  /// No description provided for @assistantTooltipConversations.
  ///
  /// In fa, this message translates to:
  /// **'فهرست گفتگوها'**
  String get assistantTooltipConversations;

  /// No description provided for @assistantConversations.
  ///
  /// In fa, this message translates to:
  /// **'گفتگوها'**
  String get assistantConversations;

  /// No description provided for @assistantUntitled.
  ///
  /// In fa, this message translates to:
  /// **'گفتگوی بی‌نام'**
  String get assistantUntitled;

  /// No description provided for @assistantEmptyConversations.
  ///
  /// In fa, this message translates to:
  /// **'هنوز گفتگویی ندارید'**
  String get assistantEmptyConversations;

  /// No description provided for @assistantNoMessages.
  ///
  /// In fa, this message translates to:
  /// **'این گفتگو هنوز پیامی ندارد'**
  String get assistantNoMessages;

  /// No description provided for @assistantIntro.
  ///
  /// In fa, this message translates to:
  /// **'دستیار به منو، سفارش و انبار شما دسترسی دارد. یک سؤال بپرسید تا جواب را با عدد واقعی کسب‌وکارتان بدهد.'**
  String get assistantIntro;

  /// No description provided for @assistantComposerHint.
  ///
  /// In fa, this message translates to:
  /// **'مثلاً: فروش هفت روز گذشته چطور بود؟'**
  String get assistantComposerHint;

  /// No description provided for @assistantReplyAuthor.
  ///
  /// In fa, this message translates to:
  /// **'دستیار'**
  String get assistantReplyAuthor;

  /// No description provided for @assistantMessageCount.
  ///
  /// In fa, this message translates to:
  /// **'{count} پیام'**
  String assistantMessageCount(int count);

  /// No description provided for @assistantChanges.
  ///
  /// In fa, this message translates to:
  /// **'تغییرات'**
  String get assistantChanges;

  /// No description provided for @assistantActionApproved.
  ///
  /// In fa, this message translates to:
  /// **'انجام شد'**
  String get assistantActionApproved;

  /// No description provided for @assistantActionRejected.
  ///
  /// In fa, this message translates to:
  /// **'رد شد'**
  String get assistantActionRejected;

  /// No description provided for @assistantRecipeSuggested.
  ///
  /// In fa, this message translates to:
  /// **'ساخت رسپی پیشنهاد می‌شود'**
  String get assistantRecipeSuggested;

  /// No description provided for @assistantRecipeNotSuggested.
  ///
  /// In fa, this message translates to:
  /// **'ساخت رسپی پیشنهاد نمی‌شود'**
  String get assistantRecipeNotSuggested;

  /// No description provided for @assistantRecipeReason.
  ///
  /// In fa, this message translates to:
  /// **'دلیل'**
  String get assistantRecipeReason;

  /// No description provided for @assistantRecipeBuild.
  ///
  /// In fa, this message translates to:
  /// **'ساخت رسپی'**
  String get assistantRecipeBuild;

  /// No description provided for @assistantRecipeAddToInventory.
  ///
  /// In fa, this message translates to:
  /// **'به انبار اضافه شود'**
  String get assistantRecipeAddToInventory;

  /// No description provided for @assistantRecipeMissing.
  ///
  /// In fa, this message translates to:
  /// **'در انبار موجود نیست'**
  String get assistantRecipeMissing;

  /// No description provided for @assistantRecipeInStock.
  ///
  /// In fa, this message translates to:
  /// **'موجودی: {stock}'**
  String assistantRecipeInStock(String stock);

  /// No description provided for @assistantConfirmHint.
  ///
  /// In fa, this message translates to:
  /// **'با تأیید، این تغییر روی منو و انبار شما اعمال می‌شود.'**
  String get assistantConfirmHint;

  /// No description provided for @assistantActionFailed.
  ///
  /// In fa, this message translates to:
  /// **'تأیید ناموفق بود؛ پیشنهاد هنوز اجرا نشده است.'**
  String get assistantActionFailed;

  /// No description provided for @assistantActionExpired.
  ///
  /// In fa, this message translates to:
  /// **'این پیشنهاد منقضی شده است؛ دوباره درخواست دهید.'**
  String get assistantActionExpired;

  /// No description provided for @assistantActionExpires.
  ///
  /// In fa, this message translates to:
  /// **'این پیشنهاد تا {time} معتبر است.'**
  String assistantActionExpires(String time);

  /// No description provided for @assistantConfirmationPhraseHint.
  ///
  /// In fa, this message translates to:
  /// **'عبارت تأیید را وارد کنید'**
  String get assistantConfirmationPhraseHint;

  /// No description provided for @assistantConfirmationPhraseHelp.
  ///
  /// In fa, this message translates to:
  /// **'برای اجرا دقیقاً «{phrase}» را وارد کنید.'**
  String assistantConfirmationPhraseHelp(String phrase);

  /// No description provided for @assistantDeleteTitle.
  ///
  /// In fa, this message translates to:
  /// **'حذف گفتگو؟'**
  String get assistantDeleteTitle;

  /// No description provided for @assistantDeleteBody.
  ///
  /// In fa, this message translates to:
  /// **'همهٔ پیام‌های این گفتگو برای همیشه حذف می‌شود.'**
  String get assistantDeleteBody;

  /// No description provided for @actionSend.
  ///
  /// In fa, this message translates to:
  /// **'ارسال'**
  String get actionSend;

  /// No description provided for @actionNewChat.
  ///
  /// In fa, this message translates to:
  /// **'گفتگوی جدید'**
  String get actionNewChat;

  /// No description provided for @actionDelete.
  ///
  /// In fa, this message translates to:
  /// **'حذف'**
  String get actionDelete;

  /// No description provided for @actionConfirm.
  ///
  /// In fa, this message translates to:
  /// **'تأیید'**
  String get actionConfirm;

  /// No description provided for @actionCancel.
  ///
  /// In fa, this message translates to:
  /// **'انصراف'**
  String get actionCancel;

  /// No description provided for @actionRefresh.
  ///
  /// In fa, this message translates to:
  /// **'تازه‌کردن'**
  String get actionRefresh;

  /// No description provided for @actionDismissNotice.
  ///
  /// In fa, this message translates to:
  /// **'بستن پیام'**
  String get actionDismissNotice;

  /// No description provided for @ordersTitle.
  ///
  /// In fa, this message translates to:
  /// **'سفارش‌ها'**
  String get ordersTitle;

  /// No description provided for @ordersToday.
  ///
  /// In fa, this message translates to:
  /// **'سفارش‌های امروز'**
  String get ordersToday;

  /// No description provided for @ordersActive.
  ///
  /// In fa, this message translates to:
  /// **'فعال'**
  String get ordersActive;

  /// No description provided for @ordersEmpty.
  ///
  /// In fa, this message translates to:
  /// **'سفارشی پیدا نشد'**
  String get ordersEmpty;

  /// No description provided for @ordersLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت سفارش‌ها...'**
  String get ordersLoading;

  /// No description provided for @ordersLoadMore.
  ///
  /// In fa, this message translates to:
  /// **'بارگذاری سفارش‌های بیشتر'**
  String get ordersLoadMore;

  /// No description provided for @ordersLoadingMore.
  ///
  /// In fa, this message translates to:
  /// **'در حال بارگذاری سفارش‌های بیشتر...'**
  String get ordersLoadingMore;

  /// No description provided for @ordersEndOfList.
  ///
  /// In fa, this message translates to:
  /// **'همهٔ سفارش‌ها نمایش داده شد'**
  String get ordersEndOfList;

  /// No description provided for @ordersSearchHint.
  ///
  /// In fa, this message translates to:
  /// **'جستجو با شماره، نام یا میز...'**
  String get ordersSearchHint;

  /// No description provided for @ordersAll.
  ///
  /// In fa, this message translates to:
  /// **'همه'**
  String get ordersAll;

  /// No description provided for @ordersFilterStatus.
  ///
  /// In fa, this message translates to:
  /// **'وضعیت'**
  String get ordersFilterStatus;

  /// No description provided for @ordersFilterType.
  ///
  /// In fa, this message translates to:
  /// **'نوع'**
  String get ordersFilterType;

  /// No description provided for @ordersNewOrder.
  ///
  /// In fa, this message translates to:
  /// **'سفارش تازه'**
  String get ordersNewOrder;

  /// No description provided for @ordersTools.
  ///
  /// In fa, this message translates to:
  /// **'ابزارها'**
  String get ordersTools;

  /// No description provided for @ordersDetail.
  ///
  /// In fa, this message translates to:
  /// **'جزئیات سفارش'**
  String get ordersDetail;

  /// No description provided for @ordersCustomer.
  ///
  /// In fa, this message translates to:
  /// **'مشتری'**
  String get ordersCustomer;

  /// No description provided for @ordersItems.
  ///
  /// In fa, this message translates to:
  /// **'آیتم‌ها'**
  String get ordersItems;

  /// No description provided for @ordersTotal.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ کل'**
  String get ordersTotal;

  /// No description provided for @ordersHistory.
  ///
  /// In fa, this message translates to:
  /// **'تاریخچه وضعیت'**
  String get ordersHistory;

  /// No description provided for @ordersCancelReason.
  ///
  /// In fa, this message translates to:
  /// **'دلیل لغو'**
  String get ordersCancelReason;

  /// No description provided for @ordersNotes.
  ///
  /// In fa, this message translates to:
  /// **'یادداشت'**
  String get ordersNotes;

  /// No description provided for @ordersCancelTitle.
  ///
  /// In fa, this message translates to:
  /// **'لغو سفارش؟'**
  String get ordersCancelTitle;

  /// No description provided for @ordersCancelBody.
  ///
  /// In fa, this message translates to:
  /// **'این سفارش لغو شود؟ این عمل قابل بازگشت نیست.'**
  String get ordersCancelBody;

  /// No description provided for @ordersCancelReasonHint.
  ///
  /// In fa, this message translates to:
  /// **'دلیل لغو (اختیاری، حداکثر ۵۰۰ کاراکتر)'**
  String get ordersCancelReasonHint;

  /// No description provided for @ordersConfirmCancel.
  ///
  /// In fa, this message translates to:
  /// **'بله، لغو کن'**
  String get ordersConfirmCancel;

  /// No description provided for @ordersNewArrived.
  ///
  /// In fa, this message translates to:
  /// **'سفارش جدید ثبت شد: {number}'**
  String ordersNewArrived(String number);

  /// No description provided for @ordersOffline.
  ///
  /// In fa, this message translates to:
  /// **'اتصال قطع است؛ تلاش مجدد خودکار ادامه دارد. «تلاش دوباره» را برای یک دور فوری بزنید.'**
  String get ordersOffline;

  /// No description provided for @ordersFromTable.
  ///
  /// In fa, this message translates to:
  /// **'میز {table}'**
  String ordersFromTable(String table);

  /// No description provided for @navOrders.
  ///
  /// In fa, this message translates to:
  /// **'سفارش‌ها'**
  String get navOrders;

  /// No description provided for @navAssistant.
  ///
  /// In fa, this message translates to:
  /// **'دستیار'**
  String get navAssistant;

  /// No description provided for @orderStatusPending.
  ///
  /// In fa, this message translates to:
  /// **'در انتظار تایید'**
  String get orderStatusPending;

  /// No description provided for @orderStatusConfirmed.
  ///
  /// In fa, this message translates to:
  /// **'تایید شده'**
  String get orderStatusConfirmed;

  /// No description provided for @orderStatusPreparing.
  ///
  /// In fa, this message translates to:
  /// **'در حال آماده‌سازی'**
  String get orderStatusPreparing;

  /// No description provided for @orderStatusReady.
  ///
  /// In fa, this message translates to:
  /// **'آماده'**
  String get orderStatusReady;

  /// No description provided for @orderStatusServed.
  ///
  /// In fa, this message translates to:
  /// **'سرو شد'**
  String get orderStatusServed;

  /// No description provided for @orderStatusCompleted.
  ///
  /// In fa, this message translates to:
  /// **'تکمیل شد'**
  String get orderStatusCompleted;

  /// No description provided for @orderStatusCancelled.
  ///
  /// In fa, this message translates to:
  /// **'لغو شد'**
  String get orderStatusCancelled;

  /// No description provided for @orderTypeDineIn.
  ///
  /// In fa, this message translates to:
  /// **'حضوری'**
  String get orderTypeDineIn;

  /// No description provided for @orderTypeTakeaway.
  ///
  /// In fa, this message translates to:
  /// **'بیرون‌بر'**
  String get orderTypeTakeaway;

  /// No description provided for @orderTypeDelivery.
  ///
  /// In fa, this message translates to:
  /// **'ارسال'**
  String get orderTypeDelivery;

  /// No description provided for @orderActionConfirmed.
  ///
  /// In fa, this message translates to:
  /// **'تایید سفارش'**
  String get orderActionConfirmed;

  /// No description provided for @orderActionPreparing.
  ///
  /// In fa, this message translates to:
  /// **'شروع آماده‌سازی'**
  String get orderActionPreparing;

  /// No description provided for @orderActionReady.
  ///
  /// In fa, this message translates to:
  /// **'اعلام آمادگی'**
  String get orderActionReady;

  /// No description provided for @orderActionServed.
  ///
  /// In fa, this message translates to:
  /// **'ثبت سرو'**
  String get orderActionServed;

  /// No description provided for @orderActionCompleted.
  ///
  /// In fa, this message translates to:
  /// **'تکمیل سفارش'**
  String get orderActionCompleted;

  /// No description provided for @orderActionCancelled.
  ///
  /// In fa, this message translates to:
  /// **'لغو سفارش'**
  String get orderActionCancelled;

  /// No description provided for @navDebts.
  ///
  /// In fa, this message translates to:
  /// **'بدهی‌ها'**
  String get navDebts;

  /// No description provided for @debtsTitle.
  ///
  /// In fa, this message translates to:
  /// **'بدهی مشتریان'**
  String get debtsTitle;

  /// No description provided for @debtsSearchHint.
  ///
  /// In fa, this message translates to:
  /// **'جستجو با نام، شماره یا شمارهٔ سفارش…'**
  String get debtsSearchHint;

  /// No description provided for @debtsLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت بدهی‌ها…'**
  String get debtsLoading;

  /// No description provided for @debtsEmpty.
  ///
  /// In fa, this message translates to:
  /// **'بدهی‌ای پیدا نشد'**
  String get debtsEmpty;

  /// No description provided for @debtsEmptyBody.
  ///
  /// In fa, this message translates to:
  /// **'با ثبت سفارش نسیه، بدهی مشتری اینجا جمع می‌شود.'**
  String get debtsEmptyBody;

  /// No description provided for @debtsLoadMore.
  ///
  /// In fa, this message translates to:
  /// **'بارگذاری بدهی‌های بیشتر'**
  String get debtsLoadMore;

  /// No description provided for @debtsLoadingMore.
  ///
  /// In fa, this message translates to:
  /// **'در حال بارگذاری بدهی‌های بیشتر…'**
  String get debtsLoadingMore;

  /// No description provided for @debtsEndOfList.
  ///
  /// In fa, this message translates to:
  /// **'همهٔ بدهی‌ها نمایش داده شد'**
  String get debtsEndOfList;

  /// No description provided for @debtsSummaryCount.
  ///
  /// In fa, this message translates to:
  /// **'تعداد بدهی‌ها'**
  String get debtsSummaryCount;

  /// No description provided for @debtsSummaryPaid.
  ///
  /// In fa, this message translates to:
  /// **'پرداخت‌شده'**
  String get debtsSummaryPaid;

  /// No description provided for @debtsSummaryBalance.
  ///
  /// In fa, this message translates to:
  /// **'مانده'**
  String get debtsSummaryBalance;

  /// No description provided for @debtsBalance.
  ///
  /// In fa, this message translates to:
  /// **'مانده بدهی'**
  String get debtsBalance;

  /// No description provided for @debtsTotal.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ کل'**
  String get debtsTotal;

  /// No description provided for @debtsPaid.
  ///
  /// In fa, this message translates to:
  /// **'پرداخت‌شده'**
  String get debtsPaid;

  /// No description provided for @debtsPhone.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ تماس'**
  String get debtsPhone;

  /// No description provided for @debtsOrderNumber.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ سفارش'**
  String get debtsOrderNumber;

  /// No description provided for @debtsDetailTitle.
  ///
  /// In fa, this message translates to:
  /// **'جزئیات بدهی'**
  String get debtsDetailTitle;

  /// No description provided for @debtsDetailLoadFailedBody.
  ///
  /// In fa, this message translates to:
  /// **'دریافت جزئیات این بدهی ناموفق بود؛ دوباره تلاش کنید.'**
  String get debtsDetailLoadFailedBody;

  /// No description provided for @debtsViewOrder.
  ///
  /// In fa, this message translates to:
  /// **'مشاهدهٔ سفارش'**
  String get debtsViewOrder;

  /// No description provided for @debtsHistory.
  ///
  /// In fa, this message translates to:
  /// **'تاریخچهٔ سفارش'**
  String get debtsHistory;

  /// No description provided for @debtsSettleTitle.
  ///
  /// In fa, this message translates to:
  /// **'تسویه حساب'**
  String get debtsSettleTitle;

  /// No description provided for @debtsSettleAmountLabel.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ تسویه (تومان)'**
  String get debtsSettleAmountLabel;

  /// No description provided for @debtsSettleAmountHint.
  ///
  /// In fa, this message translates to:
  /// **'مثلاً ۲۰۰۰۰۰'**
  String get debtsSettleAmountHint;

  /// No description provided for @debtsSettleAction.
  ///
  /// In fa, this message translates to:
  /// **'ثبت تسویه'**
  String get debtsSettleAction;

  /// No description provided for @debtsSettleConfirmTitle.
  ///
  /// In fa, this message translates to:
  /// **'تأیید تسویه'**
  String get debtsSettleConfirmTitle;

  /// No description provided for @debtsSettleConfirmBody.
  ///
  /// In fa, this message translates to:
  /// **'{amount} از بدهی {customer} تسویه شود؟'**
  String debtsSettleConfirmBody(String amount, String customer);

  /// No description provided for @debtsSettleSuccess.
  ///
  /// In fa, this message translates to:
  /// **'تسویه ثبت شد'**
  String get debtsSettleSuccess;

  /// No description provided for @debtsSettledFully.
  ///
  /// In fa, this message translates to:
  /// **'این بدهی تسویه شده است'**
  String get debtsSettledFully;

  /// No description provided for @debtsAccessDeniedTitle.
  ///
  /// In fa, this message translates to:
  /// **'دسترسی به بدهی‌ها ندارید'**
  String get debtsAccessDeniedTitle;

  /// No description provided for @debtsAccessDeniedBody.
  ///
  /// In fa, this message translates to:
  /// **'این بخش برای حساب شما مجاز نیست. اگر کارمند هستید، از مالک بخواهید دسترسی بدهی‌ها را بدهد؛ اگر پلن شما این قابلیت را ندارد، اشتراک را ارتقا دهید.'**
  String get debtsAccessDeniedBody;

  /// No description provided for @debtsNotFound.
  ///
  /// In fa, this message translates to:
  /// **'این بدهی پیدا نشد'**
  String get debtsNotFound;

  /// No description provided for @debtsNotFoundBody.
  ///
  /// In fa, this message translates to:
  /// **'ممکن است تسویه شده یا سفارشش لغو شده باشد.'**
  String get debtsNotFoundBody;

  /// No description provided for @debtsOffline.
  ///
  /// In fa, this message translates to:
  /// **'اتصال اینترنت برقرار نیست؛ پس از برقراری اتصال دوباره تلاش کنید.'**
  String get debtsOffline;

  /// No description provided for @debtsAmountRequired.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ را وارد کنید'**
  String get debtsAmountRequired;

  /// No description provided for @debtsAmountInvalid.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ معتبر نیست'**
  String get debtsAmountInvalid;

  /// No description provided for @debtsAmountPositive.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ باید بیشتر از صفر باشد'**
  String get debtsAmountPositive;

  /// No description provided for @debtsAmountExceeds.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ بیشتر از مانده بدهی است'**
  String get debtsAmountExceeds;

  /// No description provided for @debtsAmountTooLarge.
  ///
  /// In fa, this message translates to:
  /// **'حداکثر مبلغ هر تسویه یک میلیارد تومان است'**
  String get debtsAmountTooLarge;

  /// No description provided for @manualOrderAction.
  ///
  /// In fa, this message translates to:
  /// **'سفارش دستی'**
  String get manualOrderAction;

  /// No description provided for @manualOrderTitle.
  ///
  /// In fa, this message translates to:
  /// **'سفارش دستی'**
  String get manualOrderTitle;

  /// No description provided for @manualOrderMenu.
  ///
  /// In fa, this message translates to:
  /// **'منو'**
  String get manualOrderMenu;

  /// No description provided for @manualOrderMenusEmpty.
  ///
  /// In fa, this message translates to:
  /// **'هنوز منویی نساخته‌اید'**
  String get manualOrderMenusEmpty;

  /// No description provided for @manualOrderMenusEmptyBody.
  ///
  /// In fa, this message translates to:
  /// **'اول از پنل وب منو بسازید؛ بعد آیتم‌ها اینجا می‌آیند.'**
  String get manualOrderMenusEmptyBody;

  /// No description provided for @manualOrderMenuEmpty.
  ///
  /// In fa, this message translates to:
  /// **'این منو آیتمی ندارد'**
  String get manualOrderMenuEmpty;

  /// No description provided for @manualOrderMenuEmptyBody.
  ///
  /// In fa, this message translates to:
  /// **'آیتم‌ها را از پنل وب اضافه کنید و دوباره تلاش کنید.'**
  String get manualOrderMenuEmptyBody;

  /// No description provided for @manualOrderNoMatchingItems.
  ///
  /// In fa, this message translates to:
  /// **'آیتمی با این نام پیدا نشد'**
  String get manualOrderNoMatchingItems;

  /// No description provided for @manualOrderSearchHint.
  ///
  /// In fa, this message translates to:
  /// **'جستجوی آیتم…'**
  String get manualOrderSearchHint;

  /// No description provided for @manualOrderItems.
  ///
  /// In fa, this message translates to:
  /// **'آیتم‌های سفارش'**
  String get manualOrderItems;

  /// No description provided for @manualOrderNoLines.
  ///
  /// In fa, this message translates to:
  /// **'هنوز آیتمی انتخاب نشده است'**
  String get manualOrderNoLines;

  /// No description provided for @manualOrderOptionGroups.
  ///
  /// In fa, this message translates to:
  /// **'گزینه‌دار'**
  String get manualOrderOptionGroups;

  /// No description provided for @manualOrderRequired.
  ///
  /// In fa, this message translates to:
  /// **'اجباری'**
  String get manualOrderRequired;

  /// No description provided for @manualOrderAdd.
  ///
  /// In fa, this message translates to:
  /// **'افزودن'**
  String get manualOrderAdd;

  /// No description provided for @manualOrderUnavailable.
  ///
  /// In fa, this message translates to:
  /// **'ناموجود'**
  String get manualOrderUnavailable;

  /// No description provided for @manualOrderUnknownItem.
  ///
  /// In fa, this message translates to:
  /// **'آیتم حذف‌شده'**
  String get manualOrderUnknownItem;

  /// No description provided for @manualOrderEstimatedTotal.
  ///
  /// In fa, this message translates to:
  /// **'مبلغ تقریبی'**
  String get manualOrderEstimatedTotal;

  /// No description provided for @manualOrderDecrease.
  ///
  /// In fa, this message translates to:
  /// **'کم کردن'**
  String get manualOrderDecrease;

  /// No description provided for @manualOrderIncrease.
  ///
  /// In fa, this message translates to:
  /// **'افزایش'**
  String get manualOrderIncrease;

  /// No description provided for @manualOrderRemove.
  ///
  /// In fa, this message translates to:
  /// **'حذف خط'**
  String get manualOrderRemove;

  /// No description provided for @manualOrderCustomerName.
  ///
  /// In fa, this message translates to:
  /// **'نام مشتری'**
  String get manualOrderCustomerName;

  /// No description provided for @manualOrderCustomerPhone.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ تماس (اختیاری)'**
  String get manualOrderCustomerPhone;

  /// No description provided for @manualOrderCustomerPhoneCredit.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ تماس (برای نسیه اجباری)'**
  String get manualOrderCustomerPhoneCredit;

  /// No description provided for @manualOrderType.
  ///
  /// In fa, this message translates to:
  /// **'نوع سفارش'**
  String get manualOrderType;

  /// No description provided for @manualOrderTable.
  ///
  /// In fa, this message translates to:
  /// **'شمارهٔ میز'**
  String get manualOrderTable;

  /// No description provided for @manualOrderNotes.
  ///
  /// In fa, this message translates to:
  /// **'یادداشت (اختیاری)'**
  String get manualOrderNotes;

  /// No description provided for @manualOrderPayment.
  ///
  /// In fa, this message translates to:
  /// **'روش پرداخت'**
  String get manualOrderPayment;

  /// No description provided for @manualOrderPaymentCash.
  ///
  /// In fa, this message translates to:
  /// **'نقدی'**
  String get manualOrderPaymentCash;

  /// No description provided for @manualOrderPaymentCard.
  ///
  /// In fa, this message translates to:
  /// **'کارت'**
  String get manualOrderPaymentCard;

  /// No description provided for @manualOrderPaymentCredit.
  ///
  /// In fa, this message translates to:
  /// **'نسیه'**
  String get manualOrderPaymentCredit;

  /// No description provided for @manualOrderSubmit.
  ///
  /// In fa, this message translates to:
  /// **'ثبت سفارش'**
  String get manualOrderSubmit;

  /// No description provided for @manualOrderSubmitting.
  ///
  /// In fa, this message translates to:
  /// **'در حال ثبت…'**
  String get manualOrderSubmitting;

  /// No description provided for @manualOrderSuccess.
  ///
  /// In fa, this message translates to:
  /// **'سفارش {number} ثبت شد'**
  String manualOrderSuccess(String number);

  /// No description provided for @navMenu.
  ///
  /// In fa, this message translates to:
  /// **'منو'**
  String get navMenu;

  /// No description provided for @menuTitle.
  ///
  /// In fa, this message translates to:
  /// **'منوها'**
  String get menuTitle;

  /// No description provided for @menuDetailTitle.
  ///
  /// In fa, this message translates to:
  /// **'جزئیات منو'**
  String get menuDetailTitle;

  /// No description provided for @menuItemDetailTitle.
  ///
  /// In fa, this message translates to:
  /// **'جزئیات آیتم'**
  String get menuItemDetailTitle;

  /// No description provided for @menuDetailLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت منو…'**
  String get menuDetailLoading;

  /// No description provided for @menuItemLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت آیتم…'**
  String get menuItemLoading;

  /// No description provided for @menuLoadFailed.
  ///
  /// In fa, this message translates to:
  /// **'دریافت منوها ناموفق بود'**
  String get menuLoadFailed;

  /// No description provided for @menuDetailLoadFailed.
  ///
  /// In fa, this message translates to:
  /// **'دریافت این منو ناموفق بود'**
  String get menuDetailLoadFailed;

  /// No description provided for @menuItemLoadFailed.
  ///
  /// In fa, this message translates to:
  /// **'دریافت این آیتم ناموفق بود'**
  String get menuItemLoadFailed;

  /// No description provided for @menuEmpty.
  ///
  /// In fa, this message translates to:
  /// **'هنوز منویی ندارید'**
  String get menuEmpty;

  /// No description provided for @menuEmptyBody.
  ///
  /// In fa, this message translates to:
  /// **'اول از پنل وب منو بسازید؛ بعد دسته‌ها و آیتم‌ها اینجا می‌آیند.'**
  String get menuEmptyBody;

  /// No description provided for @menuDetailEmpty.
  ///
  /// In fa, this message translates to:
  /// **'این منو آیتمی ندارد'**
  String get menuDetailEmpty;

  /// No description provided for @menuDetailEmptyBody.
  ///
  /// In fa, this message translates to:
  /// **'با دکمهٔ «آیتم تازه» اولین آیتم را بسازید.'**
  String get menuDetailEmptyBody;

  /// No description provided for @menuItemNotFound.
  ///
  /// In fa, this message translates to:
  /// **'این آیتم در منو پیدا نشد'**
  String get menuItemNotFound;

  /// No description provided for @menuItemNotFoundBody.
  ///
  /// In fa, this message translates to:
  /// **'ممکن است حذف شده باشد؛ با تلاش دوباره منو تازه می‌شود.'**
  String get menuItemNotFoundBody;

  /// No description provided for @menuCategoriesCount.
  ///
  /// In fa, this message translates to:
  /// **'{count} دسته'**
  String menuCategoriesCount(String count);

  /// No description provided for @menuItemsCount.
  ///
  /// In fa, this message translates to:
  /// **'{count} آیتم'**
  String menuItemsCount(String count);

  /// No description provided for @menuItemPrice.
  ///
  /// In fa, this message translates to:
  /// **'قیمت'**
  String get menuItemPrice;

  /// No description provided for @menuItemAvailable.
  ///
  /// In fa, this message translates to:
  /// **'موجود'**
  String get menuItemAvailable;

  /// No description provided for @menuItemUnavailable.
  ///
  /// In fa, this message translates to:
  /// **'ناموجود'**
  String get menuItemUnavailable;

  /// No description provided for @menuItemDescription.
  ///
  /// In fa, this message translates to:
  /// **'توضیحات'**
  String get menuItemDescription;

  /// No description provided for @menuItemOptions.
  ///
  /// In fa, this message translates to:
  /// **'گروه‌های گزینه'**
  String get menuItemOptions;

  /// No description provided for @menuItemNoOptions.
  ///
  /// In fa, this message translates to:
  /// **'این آیتم گروه گزینه ندارد'**
  String get menuItemNoOptions;

  /// No description provided for @menuRequiredOption.
  ///
  /// In fa, this message translates to:
  /// **'اجباری'**
  String get menuRequiredOption;

  /// No description provided for @menuEditOpen.
  ///
  /// In fa, this message translates to:
  /// **'ویرایش آیتم'**
  String get menuEditOpen;

  /// No description provided for @menuEditTitle.
  ///
  /// In fa, this message translates to:
  /// **'ویرایش آیتم منو'**
  String get menuEditTitle;

  /// No description provided for @menuEditTitleNamed.
  ///
  /// In fa, this message translates to:
  /// **'ویرایش «{name}»'**
  String menuEditTitleNamed(String name);

  /// No description provided for @menuEditLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت آیتم برای ویرایش…'**
  String get menuEditLoading;

  /// No description provided for @menuEditLoadFailed.
  ///
  /// In fa, this message translates to:
  /// **'دریافت این آیتم برای ویرایش ناموفق بود'**
  String get menuEditLoadFailed;

  /// No description provided for @menuEditNotFound.
  ///
  /// In fa, this message translates to:
  /// **'این آیتم دیگر در منو نیست'**
  String get menuEditNotFound;

  /// No description provided for @menuEditNotFoundBody.
  ///
  /// In fa, this message translates to:
  /// **'ممکن است از پنل وب حذف شده باشد؛ به منو برگردید.'**
  String get menuEditNotFoundBody;

  /// No description provided for @menuEditPriceLabel.
  ///
  /// In fa, this message translates to:
  /// **'قیمت (تومان)'**
  String get menuEditPriceLabel;

  /// No description provided for @menuEditPriceHint.
  ///
  /// In fa, this message translates to:
  /// **'مثلاً 50000'**
  String get menuEditPriceHint;

  /// No description provided for @menuEditDescriptionLabel.
  ///
  /// In fa, this message translates to:
  /// **'توضیحات'**
  String get menuEditDescriptionLabel;

  /// No description provided for @menuEditAvailableLabel.
  ///
  /// In fa, this message translates to:
  /// **'موجود برای سفارش'**
  String get menuEditAvailableLabel;

  /// No description provided for @menuEditAvailableHint.
  ///
  /// In fa, this message translates to:
  /// **'ناموجود هم در منو دیده می‌شود ولی قابل سفارش نیست.'**
  String get menuEditAvailableHint;

  /// No description provided for @menuEditUnpublished.
  ///
  /// In fa, this message translates to:
  /// **'منتشرنشده'**
  String get menuEditUnpublished;

  /// No description provided for @menuEditUnpublishedBody.
  ///
  /// In fa, this message translates to:
  /// **'این تغییرات فقط روی گوشی شماست؛ تا «انتشار» روی منو اعمال نمی‌شود.'**
  String get menuEditUnpublishedBody;

  /// No description provided for @menuEditPendingCount.
  ///
  /// In fa, this message translates to:
  /// **'{count} تغییر منتشرنشده'**
  String menuEditPendingCount(String count);

  /// No description provided for @menuEditDiffTitle.
  ///
  /// In fa, this message translates to:
  /// **'تغییرات در انتظار انتشار'**
  String get menuEditDiffTitle;

  /// No description provided for @menuEditDiffPrice.
  ///
  /// In fa, this message translates to:
  /// **'قیمت: از {from} به {to}'**
  String menuEditDiffPrice(String from, String to);

  /// No description provided for @menuEditDiffDescription.
  ///
  /// In fa, this message translates to:
  /// **'توضیحات: از {from} به {to}'**
  String menuEditDiffDescription(String from, String to);

  /// No description provided for @menuEditDiffAvailable.
  ///
  /// In fa, this message translates to:
  /// **'موجودی: از {from} به {to}'**
  String menuEditDiffAvailable(String from, String to);

  /// No description provided for @menuEditFieldPrice.
  ///
  /// In fa, this message translates to:
  /// **'قیمت'**
  String get menuEditFieldPrice;

  /// No description provided for @menuEditFieldDescription.
  ///
  /// In fa, this message translates to:
  /// **'توضیحات'**
  String get menuEditFieldDescription;

  /// No description provided for @menuEditFieldAvailable.
  ///
  /// In fa, this message translates to:
  /// **'موجودی'**
  String get menuEditFieldAvailable;

  /// No description provided for @menuEditEmptyValue.
  ///
  /// In fa, this message translates to:
  /// **'—'**
  String get menuEditEmptyValue;

  /// No description provided for @menuEditPublish.
  ///
  /// In fa, this message translates to:
  /// **'انتشار تغییرات'**
  String get menuEditPublish;

  /// No description provided for @menuEditPublishing.
  ///
  /// In fa, this message translates to:
  /// **'در حال انتشار…'**
  String get menuEditPublishing;

  /// No description provided for @menuEditRevert.
  ///
  /// In fa, this message translates to:
  /// **'دور انداختن تغییرات'**
  String get menuEditRevert;

  /// No description provided for @menuEditPublished.
  ///
  /// In fa, this message translates to:
  /// **'تغییرات منتشر شد'**
  String get menuEditPublished;

  /// No description provided for @menuEditNoChanges.
  ///
  /// In fa, this message translates to:
  /// **'تغییری برای انتشار نیست'**
  String get menuEditNoChanges;

  /// No description provided for @menuEditConflictTitle.
  ///
  /// In fa, this message translates to:
  /// **'این آیتم از جای دیگری تغییر کرده'**
  String get menuEditConflictTitle;

  /// No description provided for @menuEditConflictBody.
  ///
  /// In fa, this message translates to:
  /// **'نسخهٔ روی سرور با نسخه‌ای که باز کردید فرق دارد ({fields}). برای اینکه تغییرات پنل وب را پاک نکنید، اول نسخهٔ سرور را ببینید.'**
  String menuEditConflictBody(String fields);

  /// No description provided for @menuEditConflictReload.
  ///
  /// In fa, this message translates to:
  /// **'دریافت نسخهٔ سرور'**
  String get menuEditConflictReload;

  /// No description provided for @menuEditConflictDiscard.
  ///
  /// In fa, this message translates to:
  /// **'دور انداختن تغییرات من'**
  String get menuEditConflictDiscard;

  /// No description provided for @menuEditLeaveTitle.
  ///
  /// In fa, this message translates to:
  /// **'تغییرات منتشرنشده را دور بریزیم؟'**
  String get menuEditLeaveTitle;

  /// No description provided for @menuEditLeaveBody.
  ///
  /// In fa, this message translates to:
  /// **'این تغییرات هنوز روی سرور نرفته‌اند و با خروج از بین می‌روند.'**
  String get menuEditLeaveBody;

  /// No description provided for @menuEditLeaveStay.
  ///
  /// In fa, this message translates to:
  /// **'ادامهٔ ویرایش'**
  String get menuEditLeaveStay;

  /// No description provided for @menuEditLeaveDiscard.
  ///
  /// In fa, this message translates to:
  /// **'دور انداختن و خروج'**
  String get menuEditLeaveDiscard;

  /// No description provided for @menuEditErrorPrice.
  ///
  /// In fa, this message translates to:
  /// **'قیمت معتبر نیست'**
  String get menuEditErrorPrice;

  /// No description provided for @menuEditErrorForm.
  ///
  /// In fa, this message translates to:
  /// **'درخواست ویرایش پذیرفته نشد'**
  String get menuEditErrorForm;

  /// No description provided for @menuItemCreateAction.
  ///
  /// In fa, this message translates to:
  /// **'آیتم تازه'**
  String get menuItemCreateAction;

  /// No description provided for @menuItemCreateTitle.
  ///
  /// In fa, this message translates to:
  /// **'ساخت آیتم منو'**
  String get menuItemCreateTitle;

  /// No description provided for @menuItemCreateTitleNamed.
  ///
  /// In fa, this message translates to:
  /// **'آیتم تازه در «{name}»'**
  String menuItemCreateTitleNamed(String name);

  /// No description provided for @menuItemCreateLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت دسته‌های منو…'**
  String get menuItemCreateLoading;

  /// No description provided for @menuItemCreateLoadFailed.
  ///
  /// In fa, this message translates to:
  /// **'دریافت این منو برای ساخت آیتم ناموفق بود'**
  String get menuItemCreateLoadFailed;

  /// No description provided for @menuItemCreateNoCategories.
  ///
  /// In fa, this message translates to:
  /// **'این منو هنوز دسته‌ای ندارد'**
  String get menuItemCreateNoCategories;

  /// No description provided for @menuItemCreateNoCategoriesBody.
  ///
  /// In fa, this message translates to:
  /// **'هر آیتم باید در یک دسته باشد؛ اول یک دسته بسازید.'**
  String get menuItemCreateNoCategoriesBody;

  /// No description provided for @menuItemCreateCategoryLabel.
  ///
  /// In fa, this message translates to:
  /// **'دسته'**
  String get menuItemCreateCategoryLabel;

  /// No description provided for @menuItemCreateNameLabel.
  ///
  /// In fa, this message translates to:
  /// **'نام آیتم'**
  String get menuItemCreateNameLabel;

  /// No description provided for @menuItemCreateNameHint.
  ///
  /// In fa, this message translates to:
  /// **'مثلاً پیتزا پپرونی'**
  String get menuItemCreateNameHint;

  /// No description provided for @menuItemCreateCreated.
  ///
  /// In fa, this message translates to:
  /// **'آیتم ساخته شد'**
  String get menuItemCreateCreated;

  /// No description provided for @menuItemCreateInvalidForm.
  ///
  /// In fa, this message translates to:
  /// **'فرم کامل نیست؛ فیلدهای مشخص‌شده را بررسی کنید'**
  String get menuItemCreateInvalidForm;

  /// No description provided for @menuItemCreateUnpublishedBody.
  ///
  /// In fa, this message translates to:
  /// **'این آیتم هنوز روی سرور نیست؛ فقط با «ساخت آیتم» به منو اضافه می‌شود.'**
  String get menuItemCreateUnpublishedBody;

  /// No description provided for @menuItemCreateDiffName.
  ///
  /// In fa, this message translates to:
  /// **'نام: {name}'**
  String menuItemCreateDiffName(String name);

  /// No description provided for @menuItemCreateDiffPrice.
  ///
  /// In fa, this message translates to:
  /// **'قیمت: {price}'**
  String menuItemCreateDiffPrice(String price);

  /// No description provided for @menuItemCreateDiffDescription.
  ///
  /// In fa, this message translates to:
  /// **'توضیحات: {description}'**
  String menuItemCreateDiffDescription(String description);

  /// No description provided for @menuItemCreateDiffAvailable.
  ///
  /// In fa, this message translates to:
  /// **'وضعیت: {available}'**
  String menuItemCreateDiffAvailable(String available);

  /// No description provided for @menuItemCreatePublish.
  ///
  /// In fa, this message translates to:
  /// **'ساخت آیتم'**
  String get menuItemCreatePublish;

  /// No description provided for @menuItemCreatePublishing.
  ///
  /// In fa, this message translates to:
  /// **'در حال ساخت…'**
  String get menuItemCreatePublishing;

  /// No description provided for @menuItemCreateRevert.
  ///
  /// In fa, this message translates to:
  /// **'پاک کردن فرم'**
  String get menuItemCreateRevert;

  /// No description provided for @menuCategoryManageAction.
  ///
  /// In fa, this message translates to:
  /// **'مدیریت دسته‌ها'**
  String get menuCategoryManageAction;

  /// No description provided for @menuCategoryTitle.
  ///
  /// In fa, this message translates to:
  /// **'مدیریت دسته‌ها'**
  String get menuCategoryTitle;

  /// No description provided for @menuCategoryTitleNamed.
  ///
  /// In fa, this message translates to:
  /// **'دسته‌های «{name}»'**
  String menuCategoryTitleNamed(String name);

  /// No description provided for @menuCategoryLoadFailed.
  ///
  /// In fa, this message translates to:
  /// **'دریافت دسته‌های این منو ناموفق بود'**
  String get menuCategoryLoadFailed;

  /// No description provided for @menuCategoryLoading.
  ///
  /// In fa, this message translates to:
  /// **'در حال دریافت دسته‌ها…'**
  String get menuCategoryLoading;

  /// No description provided for @menuCategoryListTitle.
  ///
  /// In fa, this message translates to:
  /// **'دسته‌های منو ({count})'**
  String menuCategoryListTitle(String count);

  /// No description provided for @menuCategoryEmpty.
  ///
  /// In fa, this message translates to:
  /// **'هنوز دسته‌ای ندارید'**
  String get menuCategoryEmpty;

  /// No description provided for @menuCategoryEmptyBody.
  ///
  /// In fa, this message translates to:
  /// **'اولین دسته را از فرم بالا بسازید تا آیتم‌ها به آن اضافه شوند.'**
  String get menuCategoryEmptyBody;

  /// No description provided for @menuCategoryNewLabel.
  ///
  /// In fa, this message translates to:
  /// **'دستهٔ تازه'**
  String get menuCategoryNewLabel;

  /// No description provided for @menuCategoryRenameTitle.
  ///
  /// In fa, this message translates to:
  /// **'تغییر نام «{name}»'**
  String menuCategoryRenameTitle(String name);

  /// No description provided for @menuCategoryNameLabel.
  ///
  /// In fa, this message translates to:
  /// **'نام دسته'**
  String get menuCategoryNameLabel;

  /// No description provided for @menuCategoryNewHint.
  ///
  /// In fa, this message translates to:
  /// **'مثلاً نوشیدنی'**
  String get menuCategoryNewHint;

  /// No description provided for @menuCategoryUnpublishedBody.
  ///
  /// In fa, this message translates to:
  /// **'این تغییر فقط روی گوشی شماست؛ تا انتشار روی منو اعمال نمی‌شود.'**
  String get menuCategoryUnpublishedBody;

  /// No description provided for @menuCategorySave.
  ///
  /// In fa, this message translates to:
  /// **'ذخیرهٔ نام'**
  String get menuCategorySave;

  /// No description provided for @menuCategorySaving.
  ///
  /// In fa, this message translates to:
  /// **'در حال ذخیره…'**
  String get menuCategorySaving;

  /// No description provided for @menuCategoryCreate.
  ///
  /// In fa, this message translates to:
  /// **'ساخت دسته'**
  String get menuCategoryCreate;

  /// No description provided for @menuCategoryCreating.
  ///
  /// In fa, this message translates to:
  /// **'در حال ساخت…'**
  String get menuCategoryCreating;

  /// No description provided for @menuCategoryRevert.
  ///
  /// In fa, this message translates to:
  /// **'بازگردانی'**
  String get menuCategoryRevert;

  /// No description provided for @menuCategoryCreated.
  ///
  /// In fa, this message translates to:
  /// **'دسته ساخته شد'**
  String get menuCategoryCreated;

  /// No description provided for @menuCategoryRenamed.
  ///
  /// In fa, this message translates to:
  /// **'نام دسته ذخیره شد'**
  String get menuCategoryRenamed;

  /// No description provided for @menuCategoryInvalidForm.
  ///
  /// In fa, this message translates to:
  /// **'فرم کامل نیست؛ نام دسته را بررسی کنید'**
  String get menuCategoryInvalidForm;

  /// No description provided for @menuCategoryDeleteTitle.
  ///
  /// In fa, this message translates to:
  /// **'حذف «{name}»؟'**
  String menuCategoryDeleteTitle(String name);

  /// No description provided for @menuCategoryDeleteBody.
  ///
  /// In fa, this message translates to:
  /// **'همهٔ آیتم‌های این دسته هم حذف می‌شوند. این عمل قابل بازگشت نیست.'**
  String get menuCategoryDeleteBody;

  /// No description provided for @menuCategoryDeleteConfirm.
  ///
  /// In fa, this message translates to:
  /// **'بله، حذف کن'**
  String get menuCategoryDeleteConfirm;

  /// No description provided for @menuCategoryDeleted.
  ///
  /// In fa, this message translates to:
  /// **'دسته حذف شد'**
  String get menuCategoryDeleted;

  /// No description provided for @menuCategoryRename.
  ///
  /// In fa, this message translates to:
  /// **'تغییر نام'**
  String get menuCategoryRename;

  /// No description provided for @menuCategoryDelete.
  ///
  /// In fa, this message translates to:
  /// **'حذف دسته'**
  String get menuCategoryDelete;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en', 'fa'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'fa':
      return AppLocalizationsFa();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
