import 'package:avyd_mobile/core/menu/menu_create_draft.dart';
import 'package:avyd_mobile/core/menu/menu_edit_draft.dart';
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

  test('فهرست منوها با صفحه‌بندی از /menu خوانده می‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(<String, dynamic>{
        'success': true,
        'message': 'ok',
        'statusCode': 200,
        'data': <Object?>[
          <String, dynamic>{
            'id': 'menu-1',
            'name': 'منوی آوید',
            'slug': 'avyd',
            'categoriesCount': 2,
            'itemsCount': 7,
          },
        ],
        'meta': <String, dynamic>{
          'page': 1,
          'limit': 20,
          'total': 1,
          'totalPages': 1,
        },
      }),
    );

    final result = await _repository(adapter).list();

    final request = adapter.requests.single;
    expect(request.method, 'GET');
    expect(request.path, '/menu');
    expect(request.queryParameters['page'], '1');
    expect(request.queryParameters['limit'], '20');
    expect(request.queryParameters.containsKey('search'), isFalse);
    expect(result.items.single.name, 'منوی آوید');
    expect(result.items.single.itemsCount, 7);
    expect(result.total, 1);
  });

  test('جستجو trim می‌شود و خالی فرستاده نمی‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(<String, dynamic>{
        'success': true,
        'message': 'ok',
        'statusCode': 200,
        'data': <Object?>[],
        'meta': <String, dynamic>{'page': 1, 'limit': 20, 'total': 0},
      }),
    );

    await _repository(adapter).list(search: '  ناهار  ');

    expect(adapter.requests.single.queryParameters['search'], 'ناهار');
  });

  test('جزئیات آیتم از همان درخت منو خوانده می‌شود، نه مسیر جدا', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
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
                },
              ],
            },
          ],
        }),
      ),
    );

    final result = await _repository(adapter).itemDetail('menu-1', 'item-1');

    expect(adapter.requests, hasLength(1));
    expect(adapter.requests.single.method, 'GET');
    expect(adapter.requests.single.path, '/menu/menu-1');
    expect(result.menu.id, 'menu-1');
    expect(result.item?.name, 'چای');
  });

  test('آیتم حذف‌شده null برمی‌گرداند ولی درخت منو می‌ماند', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'categories': <Object?>[],
        }),
      ),
    );

    final result = await _repository(adapter).itemDetail('menu-1', 'gone');

    expect(result.menu.id, 'menu-1');
    expect(result.item, isNull);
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

  test('انتشار ویرایش با POST /item/update و بدنهٔ دقیق DTO می‌رود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'categories': <Object?>[
            <String, dynamic>{
              'id': 'cat-1',
              'name': 'نوشیدنی',
              'items': <Object?>[
                <String, dynamic>{
                  'id': 'item-1',
                  'name': 'چای',
                  'description': 'تازه',
                  'price': 60000,
                  'available': false,
                },
              ],
            },
          ],
        }),
      ),
    );

    final menu = await _repository(adapter).updateItem(
      const UpdateItemBody(itemId: 'item-1', price: 60000, available: false),
    );

    final request = adapter.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/item/update');
    // فقط فیلدهای مستند و عوض‌شده؛ description اینجا فرستاده نشده است.
    expect(request.data, <String, dynamic>{
      'itemId': 'item-1',
      'price': 60000,
      'available': false,
    });
    expect(menu.id, 'menu-1');
    expect(menu.itemById('item-1')?.price, 60000);
    expect(menu.itemById('item-1')?.available, isFalse);
  });

  test('۴۰۰ فیلدهای UpdateItemDto در ApiFailure.fieldErrors می‌ماند', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(<String, dynamic>{
        'success': false,
        'statusCode': 400,
        'message': 'اعتبارسنجی ناموفق بود',
        'data': null,
        'errors': <Object?>[
          <String, dynamic>{
            'field': 'price',
            'code': 'min',
            'message': 'قیمت نمی‌تواند منفی باشد',
          },
        ],
      }, statusCode: 400),
    );

    await expectLater(
      _repository(
        adapter,
      ).updateItem(const UpdateItemBody(itemId: 'item-1', price: -1)),
      throwsA(
        isA<ApiFailure>()
            .having((failure) => failure.statusCode, 'statusCode', 400)
            .having(
              (failure) => failure.messageForField('price'),
              'price',
              'قیمت نمی‌تواند منفی باشد',
            ),
      ),
    );
  });

  test('ساخت آیتم multipart با فیلدهای براکتی DTO می‌رود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'categories': <Object?>[
            <String, dynamic>{
              'id': 'cat-1',
              'name': 'نوشیدنی',
              'items': <Object?>[
                <String, dynamic>{
                  'id': 'item-2',
                  'name': 'چای سبز',
                  'price': 60000,
                  'available': true,
                },
              ],
            },
          ],
        }),
      ),
    );

    final menu = await _repository(adapter).createItem(
      const CreateItemBody(
        categoryId: 'cat-1',
        name: 'چای سبز',
        price: 60000,
        available: true,
      ),
    );

    final request = adapter.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/item/create');
    final form = request.data as FormData;
    expect(
      <String, String>{for (final field in form.fields) field.key: field.value},
      <String, String>{
        'categoryId': 'cat-1',
        'name': 'چای سبز',
        'price': '60000',
        'available': 'true',
      },
    );
    expect(menu.itemById('item-2')?.name, 'چای سبز');
  });

  test('ساخت دسته multipart با menuId و name می‌رود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'categories': <Object?>[
            <String, dynamic>{
              'id': 'cat-2',
              'name': 'دسر',
              'items': <Object?>[],
            },
          ],
        }),
      ),
    );

    await _repository(
      adapter,
    ).createCategory(const CreateCategoryBody(menuId: 'menu-1', name: 'دسر'));

    final request = adapter.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/category/create');
    final form = request.data as FormData;
    expect(
      <String, String>{for (final field in form.fields) field.key: field.value},
      <String, String>{'menuId': 'menu-1', 'name': 'دسر'},
    );
  });

  test('تغییر نام دسته multipart با categoryId و name می‌رود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'categories': <Object?>[
            <String, dynamic>{
              'id': 'cat-1',
              'name': 'گرم',
              'items': <Object?>[],
            },
          ],
        }),
      ),
    );

    await _repository(adapter).updateCategory(
      const UpdateCategoryBody(categoryId: 'cat-1', name: 'گرم'),
    );

    final request = adapter.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/category/update');
    final form = request.data as FormData;
    expect(
      <String, String>{for (final field in form.fields) field.key: field.value},
      <String, String>{'categoryId': 'cat-1', 'name': 'گرم'},
    );
  });

  test('حذف دسته DELETE /category/:id است و id encode می‌شود', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(
        envelope(<String, dynamic>{
          'id': 'menu-1',
          'name': 'منوی آوید',
          'categories': <Object?>[],
        }),
      ),
    );

    final menu = await _repository(adapter).deleteCategory('cat/1');

    final request = adapter.requests.single;
    expect(request.method, 'DELETE');
    expect(request.path, '/category/cat%2F1');
    expect(menu.id, 'menu-1');
  });

  test('۴۰۰ ساخت آیتم خطاهای فیلد را در ApiFailure نگه می‌دارد', () async {
    final adapter = RecordingAdapter(
      (_) async => jsonResponse(<String, dynamic>{
        'success': false,
        'statusCode': 400,
        'message': 'اعتبارسنجی ناموفق بود',
        'data': null,
        'errors': <Object?>[
          <String, dynamic>{
            'field': 'name',
            'code': 'isNotEmpty',
            'message': 'نام الزامی است',
          },
        ],
      }, statusCode: 400),
    );

    await expectLater(
      _repository(adapter).createItem(
        const CreateItemBody(
          categoryId: 'cat-1',
          name: '',
          price: 0,
          available: true,
        ),
      ),
      throwsA(
        isA<ApiFailure>().having(
          (failure) => failure.messageForField('name'),
          'name',
          'نام الزامی است',
        ),
      ),
    );
  });
}
