/// پیکربندی زمان اجرای اپ.
///
/// همهٔ مقادیر از `--dart-define` می‌آیند و در زمان **کامپایل** داخل باینری پخته
/// می‌شوند — دقیقاً مثل `NEXT_PUBLIC_API_URL` در فرانت‌اند
/// (`docs/05-api/contract.md` §۱). اپ **فایل `.env` ندارد** و نباید داشته باشد.
///
/// ```bash
/// flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000
/// ```
class AppConfig {
  const AppConfig({required this.apiBaseUrl, required this.apiLanguage});

  /// خواندن از `--dart-define`. مقادیر پیش‌فرض برای شبیه‌ساز اندروید است.
  factory AppConfig.fromEnvironment() => const AppConfig(
    apiBaseUrl: String.fromEnvironment(
      'API_BASE_URL',
      defaultValue: defaultBaseUrl,
    ),
    apiLanguage: String.fromEnvironment(
      'API_LANGUAGE',
      defaultValue: defaultApiLanguage,
    ),
  );

  /// `10.0.2.2` آدرس میزبان از دید شبیه‌ساز اندروید است. `localhost` یعنی خودِ
  /// دستگاه، نه کامپیوتر شما. روی گوشی واقعی باید IP همان شبکه را بدهید.
  static const String defaultBaseUrl = 'http://10.0.2.2:5000';

  /// بک‌اند با `Accept-Language: fa` جواب می‌دهد و fallback آن `fa` است
  /// (`backend/src/app.module.ts`). فرانت‌اند هم همیشه همین را می‌فرستد.
  static const String defaultApiLanguage = 'fa';

  /// بدون پیشوند `/api` — بک‌اند پیشوند ندارد. پشت Nginx باید `/api` را در
  /// همین مقدار نگه دارید، چون Nginx آن را می‌برد
  /// (`nginx/nginx.conf` → `rewrite ^/api/(.*) /$1 break`).
  final String apiBaseUrl;

  /// مقدار هدر `Accept-Language`.
  final String apiLanguage;

  /// ساخت آدرس نهایی از مسیر نسبی + query.
  Uri resolve(String path, {Map<String, String>? query}) {
    final uri = Uri.parse(joinApiUrl(apiBaseUrl, path));
    if (query == null || query.isEmpty) {
      return uri;
    }
    return uri.replace(queryParameters: <String, String>{
      ...uri.queryParameters,
      ...query,
    });
  }
}

/// `http://host:5000` + `/auth/me` → `http://host:5000/auth/me`
/// `https://host/api` + `/auth/me` → `https://host/api/auth/me`
///
/// عمداً ساده و بدون `Uri.resolve`: `resolve` وقتی پایه مسیر داشته باشد
/// (`/api`) آخرین قطعه را حذف می‌کند و مسیرها را می‌شکند.
String joinApiUrl(String base, String path) {
  final left = base.endsWith('/')
      ? base.substring(0, base.length - 1)
      : base;
  final right = path.startsWith('/') ? path : '/$path';
  return '$left$right';
}
