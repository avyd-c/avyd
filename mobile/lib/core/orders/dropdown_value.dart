/// مقدار امن یک انتخاب برای ویجت‌های دراپ‌داون.
///
/// دو دام دراپ‌داون‌های وابسته به state بیرونی:
///
/// * `DropdownButtonFormField` با مقداری که در `items` نیست assert می‌شود؛
///   فهرست منوها یا گزینه‌های فیلتر می‌تواند از بیرون عوض شود.
/// * `FormFieldState` مقدار `initialValue` را بعد از اولین ساخت نادیده
///   می‌گیرد؛ پس مقدار برگشتی باید هم در `initialValue` بنشیند و هم در
///   `key: ValueKey(...)` تا state تازه ساخته شود.
///
/// اگر [selected] در [options] باشد همان برمی‌گردد؛ وگرنه [fallback] (اگر
/// موجود باشد) و در نهایت اولین گزینه. فهرست خالی همان [fallback] است.
String clampDropdownValue(
  String selected,
  Iterable<String> options, {
  String fallback = '',
}) {
  final values = options.toList(growable: false);
  if (values.contains(selected)) {
    return selected;
  }
  if (values.contains(fallback)) {
    return fallback;
  }
  return values.isEmpty ? fallback : values.first;
}
