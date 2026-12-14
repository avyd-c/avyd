import 'package:flutter_test/flutter_test.dart';

import 'package:avyd_mobile/core/network/api_response.dart';

void main() {
  group('ApiResponse.fromJson', () {
    final success = <String, dynamic>{
      'statusCode': 200,
      'success': true,
      'message': 'عملیات با موفقیت انجام شد',
      'data': <String, dynamic>{'exists': true, 'hasPassword': false},
    };

    test('پوشش موفق را می‌خواند و data را decode می‌کند', () {
      final response = ApiResponse<Probe>.fromJson(
        success,
        (raw) => Probe(asJsonMap(raw)),
      );
      expect(response.success, isTrue);
      expect(response.message, 'عملیات با موفقیت انجام شد');
      expect(response.data?.exists, isTrue);
      expect(response.data?.hasPassword, isFalse);
    });

    test('decode وقتی data نیست اصلاً صدا زده نمی‌شود', () {
      // POST /auth/send-otp داده‌ای برنمی‌گرداند؛ مدل نباید مجبور به null شود.
      var called = false;
      final response = ApiResponse<Object?>.fromJson(
        <String, dynamic>{
          'statusCode': 200,
          'success': true,
          'message': 'کد ارسال شد',
          'data': null,
        },
        (raw) {
          called = true;
          return null;
        },
      );
      expect(called, isFalse);
      expect(response.data, isNull);
      expect(response.requireData, throwsStateError);
    });

    test('meta و errors را جدا می‌کند', () {
      final response = ApiResponse<Object?>.fromJson(
        <String, dynamic>{
          'statusCode': 400,
          'success': false,
          'message': 'ورودی نامعتبر',
          'data': null,
          'meta': <String, dynamic>{
            'page': 1,
            'limit': 20,
            'total': 5,
            'totalPages': 1,
          },
          'errors': <Object?>[
            <String, dynamic>{
              'field': 'phonenumber',
              'code': 'invalid',
              'message': 'شماره معتبر نیست',
            },
          ],
        },
        (raw) => raw,
      );
      expect(response.success, isFalse);
      expect(response.meta?.total, 5);
      expect(response.errors?.single.field, 'phonenumber');
    });

    test('فیلدهای ناشناخته نادیده گرفته می‌شوند، نه خطا', () {
      final response = ApiResponse<Object?>.fromJson(
        <String, dynamic>{
          'statusCode': 200,
          'success': true,
          'message': 'ok',
          'data': <String, dynamic>{'a': 1},
          'somethingNew': 'in the future',
        },
        (raw) => raw,
      );
      expect(response.success, isTrue);
    });
  });

  group('asJsonMap', () {
    test('Map<String, dynamic> را مستقیم برمی‌گرداند', () {
      final source = <String, dynamic>{'a': 1};
      expect(identical(asJsonMap(source), source), isTrue);
    });

    test('Map با کلید غیررشته‌ای را تبدیل می‌کند', () {
      expect(asJsonMap(<Object?, Object?>{1: 'one'}), <String, dynamic>{'1': 'one'});
    });

    test('چیز غیر map را خطا می‌دهد', () {
      expect(() => asJsonMap(<Object?>[]), throwsFormatException);
      expect(() => asJsonMap(null), throwsFormatException);
    });
  });

  group('unwrapApiData', () {
    test('پوشش {success, data} را به data باز می‌کند', () {
      expect(
        unwrapApiData(<String, dynamic>{
          'success': true,
          'message': 'ok',
          'statusCode': 200,
          'data': <String, dynamic>{'id': 'order-1'},
        }),
        <String, dynamic>{'id': 'order-1'},
      );
    });

    test('payload بدون success دست‌نخورده می‌ماند، حتی با کلید data', () {
      final source = <String, dynamic>{
        'id': 'menu-1',
        'data': <String, dynamic>{'nested': true},
      };
      expect(identical(unwrapApiData(source), source), isTrue);
    });

    test('success بدون data map همان ورودی را برمی‌گرداند', () {
      final source = <String, dynamic>{'success': true, 'data': null};
      expect(identical(unwrapApiData(source), source), isTrue);
    });
  });
}

class Probe {
  const Probe(this.json);

  final Map<String, dynamic> json;

  bool get exists => json['exists'] as bool? ?? false;

  bool get hasPassword => json['hasPassword'] as bool? ?? false;
}
