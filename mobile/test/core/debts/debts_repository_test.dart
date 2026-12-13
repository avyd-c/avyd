import 'dart:convert';
import 'dart:typed_data';

import 'package:avyd_mobile/core/debts/debts_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

/// آداپتر جعلی که هر درخواست را نگه می‌دارد تا مسیر/query/بدنه سنجیده شود.
/// هیچ شبکهٔ واقعی در کار نیست.
class _RecordingAdapter implements HttpClientAdapter {
  _RecordingAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;
  final List<RequestOptions> requests = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    requests.add(options);
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(Object? body, {int statusCode = 200}) =>
    ResponseBody.fromString(
      jsonEncode(body),
      statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );

Map<String, dynamic> _envelope(Object? data) => <String, dynamic>{
  'success': true,
  'message': 'ok',
  'statusCode': 200,
  'data': data,
};

DebtsRepository _repository(_RecordingAdapter adapter) => DebtsRepository(
  ApiClient.forTest(
    Dio(BaseOptions(baseUrl: 'http://test.local'))..httpClientAdapter = adapter,
  ),
);

Map<String, dynamic> _debtJson(String orderId) => <String, dynamic>{
  'orderId': orderId,
  'customerPhone': '09123456789',
  'customerName': 'علی',
  'orderNumber': 'A-1001',
  'status': 'served',
  'total': 300000,
  'paid': 100000,
  'balance': 200000,
};

void main() {
  group('فهرست بدهی‌ها', () {
    test('page/limit می‌رود و search خالی فرستاده نمی‌شود', () async {
      final adapter = _RecordingAdapter(
        (_) async => _json(
          _envelope(<String, dynamic>{
            'items': <Object?>[_debtJson('o1')],
            'total': 1,
            'totals': <String, dynamic>{
              'count': 1,
              'total': 300000,
              'paid': 100000,
              'balance': 200000,
            },
          }),
        ),
      );
      final page = await _repository(adapter).list();

      final request = adapter.requests.single;
      expect(request.method, 'GET');
      expect(request.path, '/order/debt');
      expect(request.queryParameters, <String, String>{
        'page': '1',
        'limit': '20',
      });
      expect(page.items.single.orderId, 'o1');
      expect(page.total, 1);
      expect(page.totals.balance, 200000);
    });

    test('search با trim و صفحهٔ دلخواه فرستاده می‌شود', () async {
      final adapter = _RecordingAdapter(
        (_) async => _json(
          _envelope(<String, dynamic>{
            'items': <Object?>[],
            'total': 0,
            'totals': <String, dynamic>{},
          }),
        ),
      );
      await _repository(adapter).list(search: '  علی  ', page: 2, limit: 5);

      expect(adapter.requests.single.queryParameters, <String, String>{
        'page': '2',
        'limit': '5',
        'search': 'علی',
      });
    });
  });

  test('جزئیات با مسیر orderId خوانده می‌شود', () async {
    final adapter = _RecordingAdapter(
      (_) async => _json(
        _envelope(<String, dynamic>{
          'debt': <String, dynamic>{
            'orderId': 'order-1',
            'customerPhone': '09123456789',
            'total': 300000,
            'paid': 100000,
            'balance': 200000,
          },
          'order': <String, dynamic>{
            'orderNumber': 'A-1001',
            'customerName': 'علی',
            'customerPhone': '09123456789',
            'total': 300000,
            'status': 'served',
          },
          'history': <Object?>[],
        }),
      ),
    );
    final detail = await _repository(adapter).detail('order-1');

    final request = adapter.requests.single;
    expect(request.method, 'GET');
    expect(request.path, '/order/debt/order-1');
    expect(detail.debt.balance, 200000);
    expect(detail.order.orderNumber, 'A-1001');
  });

  test('id در مسیر encode می‌شود', () async {
    final adapter = _RecordingAdapter(
      (_) async => _json(
        _envelope(<String, dynamic>{
          'debt': <String, dynamic>{},
          'order': <String, dynamic>{},
          'history': <Object?>[],
        }),
      ),
    );
    await _repository(adapter).detail('a/b');

    expect(adapter.requests.single.path, '/order/debt/a%2Fb');
  });

  test('تسویه فقط { orderId, amount } می‌فرستد', () async {
    final adapter = _RecordingAdapter(
      (_) async => _json(
        _envelope(<String, dynamic>{
          'orderId': 'o1',
          'customerPhone': '09123456789',
          'total': 300000,
          'paid': 300000,
          'balance': 0,
        }),
      ),
    );
    final ledger = await _repository(
      adapter,
    ).settle(orderId: 'o1', amount: 250000);

    final request = adapter.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/order/debt/settle');
    final body = request.data as Map<String, dynamic>;
    expect(body, <String, dynamic>{'orderId': 'o1', 'amount': 250000});
    expect(body.keys, hasLength(2));
    expect(ledger.balance, 0);
  });

  test('خطای سرور ApiFailure با پیام و کد وضعیت می‌شود', () async {
    final adapter = _RecordingAdapter(
      (_) async => _json(<String, dynamic>{
        'success': false,
        'statusCode': 400,
        'message': 'مبلغ تسویه معتبر نیست',
        'data': null,
      }, statusCode: 400),
    );

    await expectLater(
      _repository(adapter).settle(orderId: 'o1', amount: 0),
      throwsA(
        isA<ApiFailure>()
            .having((failure) => failure.statusCode, 'statusCode', 400)
            .having(
              (failure) => failure.serverMessage,
              'serverMessage',
              'مبلغ تسویه معتبر نیست',
            ),
      ),
    );
  });
}
