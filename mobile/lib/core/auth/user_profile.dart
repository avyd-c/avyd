import 'package:equatable/equatable.dart';

import 'package:avyd_mobile/core/network/api_response.dart';

/// پاسخ `POST /user/check-phone`.
///
/// سرور تصمیم می‌گیرد قدم بعدی چیست، نه کلاینت: اگر کاربر نبود یا رمز
/// نداشت باید OTP برود، وگرنه رمز. (همین تصمیم در
/// `frontend/src/app/login/page.tsx` گرفته می‌شود.)
class PhoneProbe extends Equatable {
  const PhoneProbe({required this.exists, required this.hasPassword});

  factory PhoneProbe.fromJson(Map<String, dynamic> json) => PhoneProbe(
    exists: json['exists'] as bool? ?? false,
    hasPassword: json['hasPassword'] as bool? ?? false,
  );

  /// پاسخ امن کاربری که وجود ندارد: هر دو `false`.
  static const PhoneProbe missing = PhoneProbe(exists: false, hasPassword: false);

  /// آیا این شماره قبلاً ثبت شده است؟
  final bool exists;

  /// آیا رمز عبور برایش تنظیم شده؟ (`false` یعنی باید از مسیر OTP رفت.)
  final bool hasPassword;

  /// قدم بعدی جریان ورود.
  bool get needsOtp => !exists || !hasPassword;

  @override
  List<Object?> get props => <Object?>[exists, hasPassword];
}

/// کاربر جاری.
///
/// **زیرمجموعهٔ عمدی** از `UserSerializer` بک‌اند: فقط چیزهایی که صفحه‌های
/// اپ واقعاً استفاده می‌کنند. باقی فیلدها (`workingDays`, `location`, …) با
/// صفحهٔ تنظیمات که در فاز بعدی می‌آید اضافه می‌شوند — داشتن مدلی که همیشه
/// پر است، وسوسهٔ نمایش `null` در UI است.
class UserProfile extends Equatable {
  const UserProfile({
    required this.id,
    required this.name,
    required this.phonenumber,
    this.businessName,
    this.businessType,
    this.logo,
    this.role = 'user',
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) => UserProfile(
    // بک‌اند `_id` می‌فرستد، نه `id`.
    id: json['_id'] as String? ?? '',
    name: json['name'] as String? ?? '',
    phonenumber: json['phonenumber'] as String? ?? '',
    businessName: json['businessName'] as String?,
    // مقادیر مجاز: cafe | restaurant | fast_food | bakery | other
    // (`backend/src/user/schemas/user.schema.ts`).
    businessType: json['businessType'] as String?,
    logo: json['logo'] as String?,
    // `UserSerializer` always sends `role`; `EmployeeSerializer` does not, and
    // identifies an employee by `username`. Classifying a missing role as
    // `user` would let an employee payload through the assistant gate.
    role: json['role'] as String? ??
        (json['username'] != null ? 'employee' : 'user'),
  );

  final String id;
  final String name;
  final String phonenumber;
  final String? businessName;

  /// `cafe | restaurant | fast_food | bakery | other`
  final String? businessType;

  /// مسیر نسبی زیر `/uploads/` — برای ساخت URL کامل به base نیاز دارد.
  final String? logo;

  /// `user | admin | employee`. دستیار فقط برای `user`/`admin` است؛ کارمند
  /// (`employee`) در API جواب ۴۰۳ می‌گیرد و app هیچ ورودی دستیار به او نشان
  /// نمی‌دهد (`canUseAssistant` در `app/navigation.dart`).
  final String role;

  bool get isPlatformAdmin => role == 'admin';

  @override
  List<Object?> get props => <Object?>[
    id,
    name,
    phonenumber,
    businessName,
    businessType,
    logo,
    role,
  ];
}

/// پوشش `data` برای endpointهایی که کل پاسخ را برمی‌گردانند، مثل ورود:
///
/// ```json
/// { "user": { "_id": "…", "name": "…" } }
/// ```
UserProfile userFromEnvelope(Object? raw) =>
    UserProfile.fromJson(asJsonMap(asJsonMap(raw)['user']));
