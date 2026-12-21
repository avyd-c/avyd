import 'package:avyd_mobile/features/orders/widgets/summary_strip_height.dart';

import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('stripHeight', () {
    test('keeps the 92dp design height at 100% text scale', () {
      expect(stripHeight(TextScaler.noScaling), 92);
    });

    test('grows to fit the card content at 150% text scale', () {
      expect(stripHeight(const TextScaler.linear(1.5)), closeTo(116, 1e-9));
    });

    test('grows to fit the card content at 200% text scale', () {
      expect(stripHeight(const TextScaler.linear(2.0)), closeTo(140, 1e-9));
    });

    test('keeps each summary value on one ellipsized line', () {
      // فرمول ارتفاع یک خط عدد را فرض می‌کند؛ اگر این قرارداد عوض شود، عدد
      // چهاررقمی در ۲۰۰٪ به دو خط می‌شکند و نوار سرریز می‌شود (#503).
      expect(summaryValueMaxLines, 1);
      expect(summaryValueOverflow, TextOverflow.ellipsis);
    });

    test('never shrinks below the 92dp minimum', () {
      expect(stripHeight(const TextScaler.linear(0.5)), 92);
      expect(stripHeight(const TextScaler.linear(1.0)), 92);
    });

    test('is monotonic as the text scale grows', () {
      final heights = <double>[
        stripHeight(const TextScaler.linear(0.8)),
        stripHeight(const TextScaler.linear(1.0)),
        stripHeight(const TextScaler.linear(1.5)),
        stripHeight(const TextScaler.linear(2.0)),
      ];
      for (var i = 1; i < heights.length; i++) {
        expect(heights[i], greaterThanOrEqualTo(heights[i - 1]));
      }
    });
  });
}
