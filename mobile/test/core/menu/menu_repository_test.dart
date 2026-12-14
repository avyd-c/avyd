import 'package:avyd_mobile/core/menu/menu_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../support/recording_adapter.dart';

MenuRepository _repository(RecordingAdapter adapter) => MenuRepository(
  ApiClient.forTest(
    Dio(BaseOptions(baseUrl: 'http://test.local'))..httpClientAdapter = adapter,
  ),
);

void main() {
  test('منو با مسیر /menu/:id خوانده و پوشش باز می‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'slug': 'avyd',
          'categories': <Object?>[
            <String, dynamic>{
              'id': 'cat-1',
              'name': 'نوشیدنی',
              'items': <Object?>[
                <String, dynamic>{
                  'id': 'item-1',
                  'name': 'چای',
                  'price': 50000,
                  'available': true,
                  'optionGroups': <Object?>[
                    <String, dynamic>{
                      'name': 'اندازه',
                      'required': true,
                      'options': <Object?>[
                        <String, dynamic>{'name': 'بزرگ', 'priceDelta': 20000},
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      ),
    );

    final menu = await _repository(adapter).detail('menu-1');

    final request = adapter.requests.single;
    expect(request.method, 'GET');
    expect(request.path, '/menu/menu-1');
    expect(menu.name, 'منوی آوید');
    expect(menu.itemById('item-1')?.optionGroups.single.required, isTrue);
  });

  test('id در مسیر encode می‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(envelope(<String, dynamic>{})),
    );

    await _repository(adapter).detail('a/b');

    expect(adapter.requests.single.path, '/menu/a%2Fb');
  });

  test('۴۰۴ سرور به ApiFailure با پیام و کد وضعیت نگاشت می‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(<String, dynamic>{
        'success': false,
        'statusCode': 404,
        'message': 'منو پیدا نشد',
        'data': null,
      }, statusCode: 404),
    );

    await expectLater(
      _repository(adapter).detail('missing'),
      throwsA(
        isA<ApiFailure>()
            .having((failure) => failure.statusCode, 'statusCode', 404)
            .having(
              (failure) => failure.serverMessage,
              'serverMessage',
              'منو پیدا نشد',
            ),
      ),
    );
  });
}
