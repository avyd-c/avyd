import 'dart:async';

import 'package:avyd_mobile/core/debts/debt_access.dart';
import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/debts/debt_pagination.dart';
import 'package:avyd_mobile/core/debts/debts_repository.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/features/debts/debts_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

DebtRow _row(String id, {int balance = 100000}) =>
    DebtRow.fromJson(<String, dynamic>{
      'orderId': id,
      'customerName': 'مشتری $id',
      'customerPhone': '09123456789',
      'orderNumber': 'A-$id',
      'status': 'served',
      'total': 100000,
      'paid': 100000 - balance,
      'balance': balance,
    });

DebtDetail _detail(String orderId, {int balance = 100000}) =>
    DebtDetail.fromJson(<String, dynamic>{
      'debt': <String, dynamic>{
        'orderId': orderId,
        'customerPhone': '09123456789',
        'total': 100000,
        'paid': 100000 - balance,
        'balance': balance,
      },
      'order': <String, dynamic>{
        'orderNumber': 'A-$orderId',
        'customerName': 'علی',
        'customerPhone': '09123456789',
        'total': 100000,
        'status': 'served',
      },
      'history': <Object?>[],
    });

DebtLedger _ledger(String orderId, {int balance = 0}) => DebtLedger(
  orderId: orderId,
  customerPhone: '09123456789',
  total: 100000,
  paid: 100000 - balance,
  balance: balance,
);

ApiFailure _httpFailure(int statusCode) => ApiFailure.from(
  statusCode: statusCode,
  body: <String, dynamic>{
    'success': false,
    'statusCode': statusCode,
    'message': 'خطا',
  },
  transport: DioExceptionType.badResponse,
);

ApiFailure _offlineFailure() => ApiFailure.from(
  statusCode: null,
  body: null,
  transport: DioExceptionType.connectionError,
);

class _FakeDebtsRepository extends DebtsRepository {
  _FakeDebtsRepository()
    : super(ApiClient.forTest(Dio(BaseOptions(baseUrl: 'http://test.local'))));

  final List<({String search, int page, int limit})> listCalls =
      <({String search, int page, int limit})>[];
  final List<String> detailCalls = <String>[];
  final List<({String orderId, int amount})> settleCalls =
      <({String orderId, int amount})>[];

  Map<int, DebtPage> listPages = <int, DebtPage>{};
  ApiFailure? listFailure;
  ApiFailure? detailFailure;
  ApiFailure? settleFailure;

  /// خطای غیر ApiFailure (مثل StateError از requireData) برای هر سه مسیر.
  Object? listError;
  Object? detailError;
  Object? settleError;
  DebtDetail Function(String orderId)? detailResponse;
  Completer<void>? settleGate;
  Completer<void>? detailGate;
  Completer<void>? listGate;

  @override
  Future<DebtPage> list({
    String search = '',
    int page = 1,
    int limit = DebtPagination.pageSize,
  }) async {
    listCalls.add((search: search, page: page, limit: limit));
    final gate = listGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = listFailure;
    if (failure != null) {
      throw failure;
    }
    final unexpected = listError;
    if (unexpected != null) {
      throw unexpected;
    }
    return listPages[page] ??
        const DebtPage(items: <DebtRow>[], total: 0, totals: DebtTotals.empty);
  }

  @override
  Future<DebtDetail> detail(String orderId) async {
    detailCalls.add(orderId);
    final gate = detailGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = detailFailure;
    if (failure != null) {
      throw failure;
    }
    final unexpected = detailError;
    if (unexpected != null) {
      throw unexpected;
    }
    return detailResponse?.call(orderId) ?? _detail(orderId);
  }

  @override
  Future<DebtLedger> settle({
    required String orderId,
    required int amount,
  }) async {
    settleCalls.add((orderId: orderId, amount: amount));
    final gate = settleGate;
    if (gate != null) {
      await gate.future;
    }
    final failure = settleFailure;
    if (failure != null) {
      throw failure;
    }
    final unexpected = settleError;
    if (unexpected != null) {
      throw unexpected;
    }
    return _ledger(orderId);
  }
}

ProviderContainer _container(_FakeDebtsRepository repository) {
  final container = ProviderContainer.test(
    overrides: [debtsRepositoryProvider.overrideWithValue(repository)],
  );
  addTearDown(container.dispose);
  return container;
}

void main() {
  test('بارگذاری اولیه ردیف‌ها و جمع کل را می‌نشاند', () async {
    final repo = _FakeDebtsRepository()
      ..listPages = <int, DebtPage>{
        1: DebtPage(
          items: <DebtRow>[_row('o1'), _row('o2')],
          total: 2,
          totals: const DebtTotals(
            count: 2,
            total: 200000,
            paid: 0,
            balance: 200000,
          ),
        ),
      };
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);

    expect(await controller.loadInitial(), isTrue);

    final state = container.read(debtsControllerProvider);
    expect(state.rows.map((row) => row.orderId), <String>['o1', 'o2']);
    expect(state.page, 1);
    expect(state.hasMore, isFalse);
    expect(state.totals.balance, 200000);
    expect(state.loading, isFalse);
    expect(state.failure, isNull);
    expect(repo.listCalls.single, (search: '', page: 1, limit: 20));
  });

  test('فهرست خالی موفق است، نه خطا', () async {
    final container = _container(_FakeDebtsRepository());
    final controller = container.read(debtsControllerProvider.notifier);

    expect(await controller.loadInitial(), isTrue);

    final state = container.read(debtsControllerProvider);
    expect(state.rows, isEmpty);
    expect(state.failure, isNull);
    expect(state.loading, isFalse);
  });

  test('خطای ۵۰۰ در state می‌ماند و بارگذاری را خاموش می‌کند', () async {
    final repo = _FakeDebtsRepository()..listFailure = _httpFailure(500);
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);

    expect(await controller.loadInitial(), isFalse);

    final state = container.read(debtsControllerProvider);
    expect(state.failure?.statusCode, 500);
    expect(state.failureKind, DebtFailureKind.other);
    expect(state.loading, isFalse);
    expect(state.offline, isFalse);
  });

  test('قطع اینترنت offline می‌سازد', () async {
    final repo = _FakeDebtsRepository()..listFailure = _offlineFailure();
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);

    await controller.loadInitial();

    expect(container.read(debtsControllerProvider).offline, isTrue);
  });

  test('۴۰۳ فهرست forbidden است و ۴۰۴ notFound', () async {
    final repo = _FakeDebtsRepository()..listFailure = _httpFailure(403);
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    expect(
      container.read(debtsControllerProvider).failureKind,
      DebtFailureKind.forbidden,
    );

    repo.listFailure = _httpFailure(404);
    await controller.loadInitial();
    expect(
      container.read(debtsControllerProvider).failureKind,
      DebtFailureKind.notFound,
    );
  });

  test('صفحهٔ بعد اضافه می‌شود و ردیف مرزی تکراری نمی‌آید', () async {
    final repo = _FakeDebtsRepository()
      ..listPages = <int, DebtPage>{
        1: DebtPage(
          items: <DebtRow>[for (var i = 1; i <= 20; i++) _row('o$i')],
          total: 25,
          totals: DebtTotals.empty,
        ),
        2: DebtPage(
          items: <DebtRow>[for (var i = 20; i <= 25; i++) _row('o$i')],
          total: 25,
          totals: DebtTotals.empty,
        ),
      };
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    expect(container.read(debtsControllerProvider).hasMore, isTrue);

    expect(await controller.loadMore(), isTrue);

    final state = container.read(debtsControllerProvider);
    expect(state.rows, hasLength(25));
    expect(state.page, 2);
    expect(state.hasMore, isFalse);
    expect(repo.listCalls.last.page, 2);
  });

  test('شکست صفحهٔ بعد ردیف‌های قبلی را نگه می‌دارد', () async {
    final repo = _FakeDebtsRepository()
      ..listPages = <int, DebtPage>{
        1: DebtPage(
          items: <DebtRow>[for (var i = 1; i <= 20; i++) _row('o$i')],
          total: 40,
          totals: DebtTotals.empty,
        ),
      };
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();

    repo.listFailure = _httpFailure(500);
    expect(await controller.loadMore(), isFalse);

    final state = container.read(debtsControllerProvider);
    expect(state.rows, hasLength(20));
    expect(state.loadingMore, isFalse);
    expect(state.loadMoreFailure?.statusCode, 500);
  });

  test('جستجو فهرست را پاک می‌کند و با search می‌رود', () async {
    final repo = _FakeDebtsRepository()
      ..listPages = <int, DebtPage>{
        1: DebtPage(
          items: <DebtRow>[_row('o1')],
          total: 1,
          totals: DebtTotals.empty,
        ),
      };
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    repo.listCalls.clear();

    expect(await controller.setSearch('  علی  '), isTrue);

    expect(repo.listCalls.single.search, 'علی');
    expect(container.read(debtsControllerProvider).search, 'علی');

    repo.listCalls.clear();
    expect(await controller.setSearch('علی'), isTrue);
    expect(repo.listCalls, isEmpty);

    // سقف ListDebtDto: طولانی‌تر از ۸۰ کاراکتر به سرور نمی‌رود.
    expect(await controller.setSearch('x' * 100), isTrue);
    expect(repo.listCalls.single.search, hasLength(80));
  });

  test('جزئیات بار می‌شود و ۴۰۳ آن forbidden است', () async {
    final repo = _FakeDebtsRepository()
      ..detailResponse = (orderId) => _detail(orderId, balance: 5000);
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);

    expect(await controller.openDetail('o1'), isTrue);
    expect(container.read(debtsControllerProvider).detail?.debt.balance, 5000);

    repo.detailFailure = _httpFailure(403);
    expect(await controller.openDetail('o1'), isFalse);
    final state = container.read(debtsControllerProvider);
    expect(state.detailFailureKind, DebtFailureKind.forbidden);
    expect(state.detailLoading, isFalse);
  });

  test('تسویهٔ هم‌زمان دوباره فرستاده نمی‌شود', () async {
    final container = _container(_FakeDebtsRepository());
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    await controller.openDetail('o1');
    final repo =
        container.read(debtsRepositoryProvider) as _FakeDebtsRepository;
    repo.settleGate = Completer<void>();

    final first = controller.settle(orderId: 'o1', amount: 1000);
    final second = await controller.settle(orderId: 'o1', amount: 1000);

    expect(second, isFalse);
    expect(repo.settleCalls, hasLength(1));
    expect(container.read(debtsControllerProvider).settling, isTrue);

    repo.settleGate!.complete();
    expect(await first, isTrue);
    expect(container.read(debtsControllerProvider).settling, isFalse);
  });

  test('settling تا پایان تازه‌سازی بعد از تسویه روشن می‌ماند', () async {
    final repo = _FakeDebtsRepository();
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    await controller.openDetail('o1');

    // تازه‌سازی بعد از تسویه را روی صفحهٔ فهرست نگه می‌داریم.
    final gate = Completer<void>();
    repo.listGate = gate;
    final first = controller.settle(orderId: 'o1', amount: 1000);
    await pumpEventQueue();

    // تسویه جواب داده ولی تازه‌سازی تمام نشده؛ درخواست دوم نباید برود.
    expect(container.read(debtsControllerProvider).settling, isTrue);
    expect(await controller.settle(orderId: 'o1', amount: 1000), isFalse);
    expect(repo.settleCalls, hasLength(1));

    gate.complete();
    expect(await first, isTrue);
    expect(container.read(debtsControllerProvider).settling, isFalse);
  });

  test('پاسخ دیررس جزئیات قبلی روی جزئیات تازه نمی‌نشیند', () async {
    final repo = _FakeDebtsRepository();
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);

    final gate = Completer<void>();
    repo.detailGate = gate;
    final first = controller.openDetail('o1');
    repo.detailGate = null;

    expect(await controller.openDetail('o2'), isTrue);
    gate.complete();

    expect(await first, isFalse);
    final state = container.read(debtsControllerProvider);
    expect(state.detail?.debt.orderId, 'o2');
    expect(state.detailFailure, isNull);
  });

  test('تسویهٔ موفق ردیف و جزئیات را وصله و هر دو را تازه می‌کند', () async {
    final repo = _FakeDebtsRepository()
      ..listPages = <int, DebtPage>{
        1: DebtPage(
          items: <DebtRow>[_row('o1')],
          total: 1,
          totals: const DebtTotals(
            count: 1,
            total: 100000,
            paid: 0,
            balance: 100000,
          ),
        ),
      };
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    await controller.openDetail('o1');
    expect(repo.listCalls, hasLength(1));
    expect(repo.detailCalls, hasLength(1));

    repo.detailResponse = (orderId) => _detail(orderId, balance: 0);
    repo.listPages = <int, DebtPage>{
      1: DebtPage(
        items: <DebtRow>[_row('o1', balance: 0)],
        total: 1,
        totals: const DebtTotals(
          count: 1,
          total: 100000,
          paid: 100000,
          balance: 0,
        ),
      ),
    };

    expect(await controller.settle(orderId: 'o1', amount: 100000), isTrue);

    // ردیف و جزئیات از پاسخ تسویه وصله شدند، بعد هر دو دوباره خوانده شدند.
    expect(repo.listCalls, hasLength(2));
    expect(repo.detailCalls, hasLength(2));
    expect(repo.settleCalls.single, (orderId: 'o1', amount: 100000));
    final state = container.read(debtsControllerProvider);
    expect(state.detail?.debt.balance, 0);
    expect(state.rows.single.balance, 0);
    expect(state.settleFailure, isNull);
  });

  test('تسویهٔ ناموفق settleFailure می‌گذارد و ردیف را عوض نمی‌کند', () async {
    final repo = _FakeDebtsRepository()
      ..listPages = <int, DebtPage>{
        1: DebtPage(
          items: <DebtRow>[_row('o1')],
          total: 1,
          totals: DebtTotals.empty,
        ),
      };
    final container = _container(repo);
    final controller = container.read(debtsControllerProvider.notifier);
    await controller.loadInitial();
    await controller.openDetail('o1');

    repo.settleFailure = _httpFailure(403);
    expect(await controller.settle(orderId: 'o1', amount: 1000), isFalse);

    final state = container.read(debtsControllerProvider);
    expect(state.settling, isFalse);
    expect(state.settleFailureKind, DebtFailureKind.forbidden);
    expect(state.rows.single.balance, 100000);
    expect(state.detail?.debt.balance, 100000);
  });

  group('خطای غیر ApiFailure پرچم‌ها را رها می‌کند (#386)', () {
    test('فهرست: loading خاموش و failure می‌نشیند', () async {
      final repo = _FakeDebtsRepository()
        ..listError = StateError('ApiResponse.data was null');
      final container = _container(repo);
      final controller = container.read(debtsControllerProvider.notifier);

      expect(await controller.loadInitial(), isFalse);

      final state = container.read(debtsControllerProvider);
      expect(state.loading, isFalse);
      expect(state.failure?.kind, FailureKind.unknown);
    });

    test('صفحهٔ بعد: loadingMore خاموش و loadMoreFailure می‌نشیند', () async {
      final repo = _FakeDebtsRepository()
        ..listError = const FormatException('bad body');
      final container = _container(repo);
      final controller = container.read(debtsControllerProvider.notifier);

      expect(await controller.loadMore(), isFalse);

      final state = container.read(debtsControllerProvider);
      expect(state.loadingMore, isFalse);
      expect(state.loadMoreFailure?.kind, FailureKind.unknown);
    });

    test('جزئیات: detailLoading خاموش و detailFailure می‌نشیند', () async {
      final repo = _FakeDebtsRepository()
        ..detailError = const FormatException('bad body');
      final container = _container(repo);
      final controller = container.read(debtsControllerProvider.notifier);

      expect(await controller.openDetail('o1'), isFalse);

      final state = container.read(debtsControllerProvider);
      expect(state.detailLoading, isFalse);
      expect(state.detailFailure?.kind, FailureKind.unknown);
    });

    test('تسویه: settling خاموش و settleFailure می‌نشیند', () async {
      final repo = _FakeDebtsRepository()
        ..settleError = StateError('ApiResponse.data was null');
      final container = _container(repo);
      final controller = container.read(debtsControllerProvider.notifier);

      expect(await controller.settle(orderId: 'o1', amount: 1000), isFalse);

      final state = container.read(debtsControllerProvider);
      expect(state.settling, isFalse);
      expect(state.settleFailure?.kind, FailureKind.unknown);
    });
  });
}
