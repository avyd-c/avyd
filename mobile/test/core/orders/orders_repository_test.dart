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
}
