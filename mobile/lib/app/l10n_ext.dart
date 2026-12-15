import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/l10n/gen/app_localizations.dart';

/// ترجمهٔ خطا و اعتبارسنجی — تنها جایی که `FailureKind` و توکن‌های
/// اعتبارسنجی به متن تبدیل می‌شوند.
///
/// قاعده: **اول پیام سرور** (خودش از `backend/src/i18n/fa` آمده و آمادهٔ
/// نمایش است)، بعد متن داخلی برای خطاهایی که سرور ندارد (قطع اینترنت، تایم‌اوت).
String localizeFailure(AppLocalizations l10n, ApiFailure failure) {
  final serverMessage = failure.serverMessage;
  if (serverMessage != null && serverMessage.isNotEmpty) {
    return serverMessage;
  }
  return localizeFailureKind(l10n, failure.kind);
}

String localizeFailureKind(AppLocalizations l10n, FailureKind kind) =>
    switch (kind) {
      FailureKind.offline => l10n.errorOffline,
      FailureKind.timeout => l10n.errorTimeout,
      FailureKind.unauthorized => l10n.errorUnauthorized,
      FailureKind.throttled => l10n.errorThrottled,
      FailureKind.invalidRequest => l10n.errorInvalidRequest,
      FailureKind.server => l10n.errorServer,
      FailureKind.cancelled => l10n.errorCancelled,
      FailureKind.unknown => l10n.errorUnknown,
    };

/// توکن اعتبارسنجی (`'required'`، `'invalid'`، …) ← متن نمایشی.
String localizeValidationToken(
  AppLocalizations l10n,
  String token, {
  String? field,
}) => switch (token) {
  'required' => l10n.errorRequired,
  'invalid' => field == 'phone' ? l10n.errorPhoneInvalid : l10n.errorCodeInvalid,
  'tooShort' => l10n.errorPasswordTooShort,
  'tooLong' => l10n.errorPasswordTooLong,
  'min' => l10n.errorMin,
  'max' => l10n.errorMax,
  'maxLength' => l10n.errorMaxLength,
  // قیمت منو (ساخت و ویرایش) یک پیام دارد؛ همین کلید مشترک است.
  'price' => l10n.menuEditErrorPrice,
  'unknownGroup' => l10n.errorOptionGroupUnknown,
  'unknownOption' => l10n.errorOptionUnknown,
  _ => l10n.errorUnknown,
};
