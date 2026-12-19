import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/orders/manual_order_body.dart';
import 'package:avyd_mobile/core/orders/manual_order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/recording_adapter.dart';

OrdersRepository _repository(RecordingAdapter adapter) => OrdersRepository(
  ApiClient.forTest(
    Dio(BaseOptions(baseUrl: 'http://test.local'))..httpClientAdapter = adapter,
  ),
);

const String _itemId = '11111111-1111-4111-8111-111111111111';

ManualOrderBody _body() => buildManualOrderBody(
  const ManualOrderInput(
    items: <ManualOrderLineInput>[
      ManualOrderLineInput(menuItemId: _itemId, qty: 2),
    ],
    type: 'dine_in',
    table: '5',
    customerName: 'علی',
  ),
).body!;

Map<String, dynamic> _detailJson(String id) => <String, dynamic>{
  'id': id,
  'orderNumber': 'A-$id',
  'type': 'dine_in',
  'table': '3',
  'customerName': 'علی',
  'status': 'pending',
  'items': <Object?>[],
  'subtotal': 240000,
  'discount': 0,
  'total': 240000,
  'statusHistory': <Object?>[],
  'notes': '',
  'source': 'owner',
  'cancelReason': '',
  'createdAt': '2026-10-26T08:00:00.000Z',
  'updatedAt': '2026-10-26T08:05:00.000Z',
};

Map<String, dynamic> _feedItemJson(String id) => <String, dynamic>{
  'id': id,
  'orderNumber': 'A-$id',
  'type': 'dine_in',
  'table': '3',
  'customerName': 'علی',
  'status': 'pending',
  'total': 100000,
  'createdAt': '2026-10-26T08:00:00.000Z',
  'updatedAt': '2026-10-26T08:00:00.000Z',
};

void main() {
  test('ساخت سفارش بدنهٔ دقیق را روی /order/create می‌فرستد', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'order-1',
          'orderNumber': 'A-1001',
          'status': 'pending',
          'total': 250000,
          'createdAt': '2026-12-14T10:00:00.000Z',
          'cancelToken': 'secret',
        }),
      ),
    );

    final created = await _repository(adapter).createManualOrder(_body());

    final request = adapter.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/order/create');
    expect(request.data, <String, dynamic>{
      'items': <Object?>[
        <String, dynamic>{'menuItemId': _itemId, 'qty': 2},
      ],
      'type': 'dine_in',
      'table': '5',
      'customerName': 'علی',
    });
    expect(created.id, 'order-1');
    expect(created.orderNumber, 'A-1001');
    expect(created.total, 250000);
  });

  test('خطای ۴۰۰ ApiFailure با پیام و خطای فیلد می‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(<String, dynamic>{
        'success': false,
        'statusCode': 400,
        'message': 'ورودی نامعتبر',
        'data': null,
        'errors': <Object?>[
          <String, dynamic>{
            'field': 'items.0.qty',
            'code': 'min',
            'message': 'تعداد باید حداقل ۱ باشد',
          },
        ],
      }, statusCode: 400),
    );

    await expectLater(
      _repository(adapter).createManualOrder(_body()),
      throwsA(
        isA<ApiFailure>()
            .having((failure) => failure.statusCode, 'statusCode', 400)
            .having(
              (failure) => failure.serverMessage,
              'serverMessage',
              'ورودی نامعتبر',
            )
            .having(
              (failure) => failure.messageForField('items.0.qty'),
              'fieldError',
              'تعداد باید حداقل ۱ باشد',
            ),
      ),
    );
  });

  group('فهرست سفارش‌ها', () {
    test('page/limit پیش‌فرض می‌رود و فیلترهای خالی فرستاده نمی‌شوند', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(<String, dynamic>{
          'success': true,
          'message': 'ok',
          'statusCode': 200,
          'data': <Object?>[_detailJson('order-1')],
          'meta': <String, dynamic>{
            'page': 1,
            'limit': 20,
            'total': 21,
            'totalPages': 2,
          },
        }),
      );

      final result = await _repository(adapter).list();

      final request = adapter.requests.single;
      expect(request.method, 'GET');
      expect(request.path, '/orders');
      expect(request.queryParameters, <String, String>{
        'page': '1',
        'limit': '20',
      });
      expect(result.items.single.id, 'order-1');
      expect(result.total, 21, reason: 'total از meta می‌آید، نه تعداد ردیف‌ها');
    });

    test('فیلترها با trim و صفحهٔ دلخواه فرستاده می‌شوند', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(<String, dynamic>{
          'success': true,
          'message': 'ok',
          'statusCode': 200,
          'data': <Object?>[],
          'meta': <String, dynamic>{
            'page': 2,
            'limit': 5,
            'total': 0,
            'totalPages': 0,
          },
        }),
      );

      await _repository(adapter).list(
        status: 'pending',
        type: 'dine_in',
        search: '  علی  ',
        page: 2,
        limit: 5,
      );

      expect(adapter.requests.single.queryParameters, <String, String>{
        'page': '2',
        'limit': '5',
        'status': 'pending',
        'type': 'dine_in',
        'search': 'علی',
      });
    });

    test('بدون meta، total برابر تعداد ردیف‌های خوانده‌شده است', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(envelope(<Object?>[
          _detailJson('order-1'),
          _detailJson('order-2'),
          'ردیف نامعتبر',
        ])),
      );

      final result = await _repository(adapter).list();

      expect(result.items.map((item) => item.id), <String>[
        'order-1',
        'order-2',
      ], reason: 'ردیف غیر map دور ریخته می‌شود');
      expect(result.total, 2);
    });
  });

  group('فید', () {
    test('limit پیش‌فرض می‌رود و since/کرسر فقط وقتی داده شوند', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(
          envelope(<String, dynamic>{
            'serverTime': '2026-10-26T08:00:00.000Z',
            'hasChanges': false,
            'updated': <Object?>[],
            'hasMore': false,
            'summary': <String, dynamic>{'today': 2, 'active': 1},
          }),
        ),
      );

      final result = await _repository(adapter).feed();

      final request = adapter.requests.single;
      expect(request.method, 'GET');
      expect(request.path, '/orders/feed');
      expect(request.queryParameters, <String, String>{'limit': '50'});
      expect(result.page.serverTime, '2026-10-26T08:00:00.000Z');
      expect(result.summary?.today, 2);
      expect(result.summary?.active, 1);
    });

    test('since و جفت کامل کرسر با هم می‌روند', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(
          envelope(<String, dynamic>{
            'serverTime': '2026-10-26T08:00:00.000Z',
            'hasChanges': true,
            'updated': <Object?>[_feedItemJson('order-1')],
            'hasMore': true,
            'nextCursorUpdatedAt': '2026-10-26T08:05:00.000Z',
            'nextCursorId': 'order-1',
          }),
        ),
      );

      final result = await _repository(adapter).feed(
        since: '2026-10-26T07:00:00.000Z',
        cursorUpdatedAt: '2026-10-26T08:05:00.000Z',
        cursorId: 'order-1',
        limit: 10,
      );

      expect(adapter.requests.single.queryParameters, <String, String>{
        'limit': '10',
        'since': '2026-10-26T07:00:00.000Z',
        'cursorUpdatedAt': '2026-10-26T08:05:00.000Z',
        'cursorId': 'order-1',
      });
      expect(result.page.updated.single.id, 'order-1');
      expect(result.page.hasMore, isTrue);
      expect(result.summary, isNull);
    });

    test('کرسر نصفه فرستاده نمی‌شود', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(
          envelope(<String, dynamic>{
            'serverTime': 'T1',
            'hasChanges': false,
            'updated': <Object?>[],
            'hasMore': false,
          }),
        ),
      );

      await _repository(adapter).feed(since: 'T0', cursorUpdatedAt: 'T1');
      expect(adapter.requests.single.queryParameters, <String, String>{
        'limit': '50',
        'since': 'T0',
      });

      final second = RecordingAdapter(
        (_) async => jsonResponse(
          envelope(<String, dynamic>{
            'serverTime': 'T1',
            'hasChanges': false,
            'updated': <Object?>[],
            'hasMore': false,
          }),
        ),
      );
      await _repository(second).feed(cursorId: 'order-1');
      expect(second.requests.single.queryParameters, <String, String>{
        'limit': '50',
      });
    });
  });

  group('جزئیات', () {
    test('GET /order/:id است و id در مسیر encode می‌شود', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(envelope(_detailJson('order-1'))),
      );

      final detail = await _repository(adapter).detail('a/b');

      final request = adapter.requests.single;
      expect(request.method, 'GET');
      expect(request.path, '/order/a%2Fb');
      expect(detail.id, 'order-1');
      expect(detail.total, 240000);
    });
  });

  group('تغییر وضعیت', () {
    test('فقط orderId/to می‌رود و note خالی حذف می‌شود', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(envelope(_detailJson('order-1'))),
      );

      await _repository(
        adapter,
      ).changeStatus(orderId: 'order-1', to: 'confirmed', note: '   ');

      final request = adapter.requests.single;
      expect(request.method, 'POST');
      expect(request.path, '/order/status');
      expect(request.data, <String, dynamic>{
        'orderId': 'order-1',
        'to': 'confirmed',
      });
    });

    test('note غیرخالی trim می‌شود و می‌ماند', () async {
      final adapter = RecordingAdapter(
        (_) async => jsonResponse(envelope(_detailJson('order-1'))),
      );

      await _repository(adapter).changeStatus(
        orderId: 'order-1',
        to: 'cancelled',
        note: '  مشتری نبود  ',
      );

      expect(adapter.requests.single.data, <String, dynamic>{
        'orderId': 'order-1',
        'to': 'cancelled',
        'note': 'مشتری نبود',
      });
    });
  });
}
