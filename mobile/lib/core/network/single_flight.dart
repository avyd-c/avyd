/// یک «پرواز مشترک»: چند صدا زدنِ `run` را، تا وقتی صدای قبلی تمام نشده،
/// روی **یک** `Future` جمع می‌کند.
///
/// کاربرِ واقعی‌اش: `POST /auth/refresh` که فقط **یک بار در دقیقه** مجاز است
/// و ده ۴۰۱ هم‌زمان نباید ده درخواست شبکه بسازد. رفتارش مستقل از شبکه است
/// و می‌توان آن را بدون Dio تست کرد.
///
/// قرارداد:
/// - صداهای هم‌زمان روی **یک** `Future` جمع می‌شوند و همگی خروجیِ **یک**
///   اجرای `action` را می‌گیرند (نه خروجی خودشان).
/// - پس از کامل شدن، `run` دوباره `action` را صدا می‌زند.
/// - اگر `action` کند exception پرتاب کند، همهٔ منتظرها همان exception را
///   می‌بینند و حالت درونی صفر می‌شود.
class SingleFlight<T> {
  SingleFlight();

  Future<T>? _pending;

  Future<T> run(Future<T> Function() action) {
    final pending = _pending;
    if (pending != null) {
      return pending;
    }
    final future = action().whenComplete(() {
      _pending = null;
    });
    _pending = future;
    return future;
  }

  /// آیا صدایی الان در حال اجراست؟ برای تشخیص بیرون.
  bool get isRunning => _pending != null;
}
