import 'package:avyd_mobile/core/auth/user_profile.dart';
import 'package:avyd_mobile/core/device/device_identity.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// ورود و خروج. تنها جایی که endpointهای auth صدا زده می‌شوند.
///
/// نکتهٔ مهم هر متد: بدنه باید **دقیقاً** همان چیزی باشد که DTO بک‌اند
/// می‌پذیرد. پایپ سراسری با `forbidNonWhitelisted` هر فیلد اضافه را ۴۰۰
/// می‌کند (`backend/src/common/apply-http-globals.ts`).
final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepository(
    ref.watch(apiClientProvider),
    ref.watch(deviceIdentityProvider),
  ),
);

class AuthRepository {
  const AuthRepository(this._client, this._deviceIdentity);

  final ApiClient _client;
  final DeviceIdentity _deviceIdentity;

  /// اعتبارنامه + هویت اختیاری دستگاه (`deviceId`/`deviceName`).
  ///
  /// هر سه مسیر ورود بک‌اند `DeviceInfoDto` را ارث می‌برند؛ اپ فقط دو مسیر
  /// ورود مالک را دارد (رمز و OTP) و `employee-login` در آن وجود ندارد.
  Future<Map<String, Object?>> _loginBody(
    Map<String, Object?> credentials,
  ) async => <String, Object?>{
    ...credentials,
    ...await _deviceIdentity.loginFields(),
  };

  /// آیا این شماره رمز دارد؟ قدم اول جریان ورود.
  Future<PhoneProbe> checkPhone(String phonenumber) async {
    final response = await _client.post<PhoneProbe>(
      Endpoints.checkPhone,
      body: <String, dynamic>{'phonenumber': phonenumber},
      decode: (raw) => PhoneProbe.fromJson(asJsonMap(raw)),
    );
    return response.data ?? PhoneProbe.missing;
  }

  /// ارسال کد تأیید. سقف: ۶ در ۳ دقیقه به تفکیک IP.
  ///
  /// کد از SMS می‌آید (`ConsoleSmsAdapter` در توسعه فقط طول را لاگ می‌کند).
  Future<void> sendOtp(String phonenumber) => _client.post<Object?>(
    Endpoints.sendOtp,
    body: <String, dynamic>{'phonenumber': phonenumber},
    decode: (raw) => raw,
  );

  Future<UserProfile> loginWithPassword(String phonenumber, String password) async {
    final response = await _client.post<UserProfile>(
      Endpoints.loginWithPassword,
      body: await _loginBody(<String, Object?>{
        'phonenumber': phonenumber,
        'password': password,
      }),
      decode: userFromEnvelope,
    );
    return response.requireData();
  }

  Future<UserProfile> loginWithOtp(String phonenumber, String code) async {
    final response = await _client.post<UserProfile>(
      Endpoints.loginWithOtp,
      body: await _loginBody(<String, Object?>{
        'phonenumber': phonenumber,
        'code': code,
      }),
      decode: userFromEnvelope,
    );
    return response.requireData();
  }

  /// کاربر جاری — تنها بررسی هویت اپ.
  ///
  /// اگر کوکی منقضی شده باشد، این درخواست ۴۰۱ می‌گیرد، اینترسپتور یک refresh
  /// می‌زند و درخواست را تکرار می‌کند؛ پس ۴۰۱ که از اینجا برسد یعنی نشست
  /// واقعاً مرده است.
  Future<UserProfile> me() async {
    final response = await _client.get<UserProfile>(
      Endpoints.userMe,
      decode: userFromEnvelope,
    );
    return response.requireData();
  }

  /// خروج: blacklist در Redis + پاک کردن کوکی‌های محلی.
  ///
  /// حتی اگر POST شکست بخورد، کوکی‌ها پاک می‌شوند تا نشست محلی نماند.
  Future<void> logout() async {
    try {
      await _client.post<Object?>(Endpoints.logout, decode: (raw) => raw);
    } finally {
      await _client.clearCookies();
    }
  }
}
