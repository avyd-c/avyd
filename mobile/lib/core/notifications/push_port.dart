/// ثبت این دستگاه برای دریافت push از سرور.
///
/// ⚠️ **پیاده‌سازی واقعی هنوز وجود ندارد و این عمدی است.** بک‌اند فقط
/// Web Push دارد و آن هم برای مرورگر:
///
/// - `POST /push/subscribe` یک `PushSubscription` مرورگر می‌گیرد
///   (`{endpoint, p256dh, auth}`) که از `navigator.serviceWorker` می‌آید
///   (`backend/src/push/dto/subscribe-push.dto.ts`). در اندروید چنین چیزی
///   وجود ندارد.
/// - جای آن، اپ به توکن **FCM** نیاز دارد و سرور باید آن را ترس `/devices` ثبت
///   کند — مسیری که هنوز ساخته نشده (known-gaps).
///
/// پس تا آن روز، تنها کانال بلادرنگ اپ پولینگ است و `DisabledPushRegistration`
/// بی‌سروصدا کار می‌کند. پیاده‌سازی واقعی (`FcmPushRegistration`) در فاز اعلان
/// می‌آید و فقط همین interface را پر می‌کند — بدون تغییر در بقیهٔ اپ.
///
/// اعلان‌های **درون‌برنامه‌ای** از این مستقل‌اند و در
/// `notification_center.dart` زندگی می‌کنند.
abstract interface class PushRegistrationPort {
  /// توکن دستگاه، یا `null` اگر push روی این دستگاه فعال نیست.
  Future<String?> deviceToken();

  /// ثبت توکن نزد سرور. پیاده‌سازی بومی: `POST /devices`.
  Future<void> register();

  /// لغو ثبت: `DELETE /devices/:id`.
  Future<void> unregister();
}

/// پیاده‌سازی بی‌اثر — وضعیت فعلی پروژه.
class DisabledPushRegistration implements PushRegistrationPort {
  const DisabledPushRegistration();

  @override
  Future<String?> deviceToken() async => null;

  @override
  Future<void> register() async {}

  @override
  Future<void> unregister() async {}
}
