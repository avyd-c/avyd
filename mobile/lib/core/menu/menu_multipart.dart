// ─────────────────────────────────────────────────────────────────────────────
// بدنهٔ multipart منو (#305، برش ۳ از #227).
//
// نوشتن منو در بک‌اند multipart است (`@UploadForm` روی
// `item.controller.ts` و `category.controller.ts`) و
// `UploadFormInterceptor` هر کلید را با lodash `set` بازسازی می‌کند
// (backend/src/upload/interceptors/upload-form.interceptor.ts).
// یعنی آرایه‌ها باید مسیر براکتیِ شماره‌دار باشند:
//
//     optionGroups[0].name        ✓
//     optionGroups[].name         ✗  (سرور ۴۰۰ می‌دهد)
//
// این فایل خالص است: هیچ ویجت، هیچ شبکه و هیچ متن فارسی نمایشی ندارد.
// ─────────────────────────────────────────────────────────────────────────────

/// یک بدنهٔ DTO را به فیلدهای تخت multipart با مسیر براکتی تبدیل می‌کند.
///
/// قواعد (همه از رفتار واقعی سرور، نه از سلیقه):
///
/// * نگاشت تودرتو: `recipe[ingredients][0].stockId`؛ عضو آرایه با نقطه به
///   ویژگی‌اش می‌رسد: `optionGroups[0].name`.
/// * آرایه: هر عضو با ایندکس خودش؛ **آرایهٔ خالی هیچ فیلدی نمی‌سازد**.
///   `objectToFormData` وب برای آرایهٔ خالی `"[]"` می‌فرستد، ولی سرور آن را
///   یک عضو خالی می‌خواند، نه آرایهٔ خالی — پس در اپ اصلاً فرستاده نمی‌شود.
/// * `null` یعنی «فرستاده نشود»؛ همان قاعدهٔ فیلدهای اختیاری DTO.
/// * `bool` به `'true'`/`'false'` تبدیل می‌شود (سرور در
///   `UploadFormInterceptor` همین دو رشته را به bool برمی‌گرداند).
/// * عدد و رشته به متن تبدیل می‌شوند؛ `0` و `false` و رشتهٔ خالی مقدارند و
///   حذف نمی‌شوند.
Map<String, String> flattenMultipart(Map<String, Object?> values) {
  final fields = <String, String>{};

  void add(List<Object> path, Object? value) {
    if (value == null) {
      return;
    }
    if (value is Map) {
      for (final entry in value.entries) {
        add(<Object>[...path, '${entry.key}'], entry.value);
      }
      return;
    }
    if (value is Iterable) {
      var index = 0;
      for (final child in value) {
        add(<Object>[...path, index], child);
        index += 1;
      }
      return;
    }
    final name = _joinPath(path);
    if (value is bool) {
      fields[name] = value ? 'true' : 'false';
      return;
    }
    fields[name] = '$value';
  }

  for (final entry in values.entries) {
    add(<Object>[entry.key], entry.value);
  }
  return fields;
}

/// `['optionGroups', 0, 'name']` → `optionGroups[0].name`.
String _joinPath(List<Object> path) {
  final buffer = StringBuffer('${path.first}');
  for (var index = 1; index < path.length; index++) {
    final segment = path[index];
    if (segment is int) {
      buffer.write('[$segment]');
    } else if (path[index - 1] is int) {
      buffer.write('.$segment');
    } else {
      buffer.write('[$segment]');
    }
  }
  return buffer.toString();
}
