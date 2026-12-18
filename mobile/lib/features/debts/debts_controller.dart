import 'package:avyd_mobile/core/debts/debt_access.dart';
import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/debts/debt_pagination.dart';
import 'package:avyd_mobile/core/debts/debts_repository.dart';
import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// وضعیت صفحهٔ بدهی‌ها و جزئیاتش — فقط حافظه، هیچ‌چیز روی دیسک نمی‌رود.
///
/// مثل `OrdersState` عمداً `copyWith` ندارد: هر انتقال از نو ساخته می‌شود تا
/// خطای کهنه جا نماند. فرم مبلغ تسویه در ویجت می‌ماند، نه اینجا.
class DebtsState extends Equatable {
  const DebtsState({
    this.rows = const <DebtRow>[],
    this.total = 0,
    this.page = 0,
    this.hasMore = false,
    this.loadingMore = false,
    this.loadMoreFailure,
    this.search = '',
    this.totals = DebtTotals.empty,
    this.loading = false,
    this.failure,
    this.detail,
    this.detailLoading = false,
    this.detailFailure,
    this.settling = false,
    this.settleFailure,
  });

  final List<DebtRow> rows;

  /// تعداد ردیف‌های منطبق با جستجو؛ مبنای صفحه‌بندی.
  final int total;

  /// آخرین صفحهٔ موفق؛ `0` یعنی فهرست هنوز بار نشده.
  final int page;

  final bool hasMore;
  final bool loadingMore;
  final ApiFailure? loadMoreFailure;
  final String search;

  /// جمع کل دفتر (همهٔ بدهی‌ها، نه فقط صفحه یا جستجو).
  final DebtTotals totals;

  final bool loading;
  final ApiFailure? failure;

  final DebtDetail? detail;
  final bool detailLoading;
  final ApiFailure? detailFailure;

  /// درخواست تسویه در جریان است — دکمه تا پایان غیرفعال می‌ماند.
  final bool settling;
  final ApiFailure? settleFailure;

  /// خطای فهرست از جنس «دسترسی ندارید» یا «پیدا نشد» است؟
  DebtFailureKind get failureKind => debtFailureKindOf(failure);

  /// قطع اینترنت — بنر «آفلاین» به‌جای خطای عمومی.
  bool get offline => failure?.kind == FailureKind.offline;

  /// ۴۰۳ روی جزئیات: قابلیت/پلن، نه خطای عمومی.
  DebtFailureKind get detailFailureKind => debtFailureKindOf(detailFailure);

  /// ۴۰۳/۴۰۴ روی تسویه.
  DebtFailureKind get settleFailureKind => debtFailureKindOf(settleFailure);

  @override
  List<Object?> get props => <Object?>[
    rows,
    total,
    page,
    hasMore,
    loadingMore,
    loadMoreFailure,
    search,
    totals,
    loading,
    failure,
    detail,
    detailLoading,
    detailFailure,
    settling,
    settleFailure,
  ];
}

final debtsControllerProvider = NotifierProvider<DebtsController, DebtsState>(
  DebtsController.new,
);

/// فهرست، جزئیات و تسویهٔ دفتر بدهی مشتری.
///
/// قرارداد مثل `OrdersController`: متدها `bool` برمی‌گردانند (`false` یعنی
/// شکست و علتش در state)، UI هیچ‌وقت `try/catch` نمی‌بیند.
class DebtsController extends Notifier<DebtsState> {
  /// سقف `search` در `ListDebtDto` بک‌اند؛ بیشتر از این ۴۰۰ می‌شود.
  static const int searchMaxLength = 80;

  /// نسل درخواست فهرست؛ پاسخ دیررس جستجوی قبلی روی نتایج تازه نمی‌نشیند.
  int _epoch = 0;

  /// نسل درخواست جزئیات؛ پاسخ دیررس سفارش قبلی روی جزئیات تازه نمی‌نشیند.
  int _detailEpoch = 0;

  @override
  DebtsState build() => const DebtsState();

  /// بارگذاری صفحهٔ اول (ورود به صفحه، تازه‌سازی، تغییر جستجو).
  Future<bool> loadInitial() async {
    final request = ++_epoch;
    state = _with(
      loading: state.rows.isEmpty,
      page: 0,
      hasMore: false,
      loadingMore: false,
      clearLoadMoreFailure: true,
    );
    try {
      final page = await ref
          .read(debtsRepositoryProvider)
          .list(search: state.search);
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = _with(
        rows: page.items,
        total: page.total,
        totals: page.totals,
        page: 1,
        hasMore: DebtPagination.hasMore(
          page: 1,
          total: page.total,
          limit: DebtPagination.pageSize,
          received: page.items.length,
        ),
        loading: false,
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = _with(loading: false, failure: failure);
      return false;
    } on Object catch (error) {
      // خطای غیر HTTP (بدنهٔ نامنتظر یا requireData) هم loading را خاموش کند.
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = _with(loading: false, failure: ApiFailure.fromUnexpected(error));
      return false;
    }
  }

  /// تازه‌سازی دستی (pull-to-refresh، دکمه، تلاش دوباره).
  Future<bool> refresh() => loadInitial();

  /// جستجو در نام/شماره/شمارهٔ سفارش (سرور، حداکثر ۸۰ کاراکتر).
  ///
  /// فهرست قبلی پاک می‌شود تا ردیف‌های جستجوی قبل با نتیجهٔ تازه قاطی نشوند.
  Future<bool> setSearch(String value) async {
    final trimmed = value.trim();
    final capped = trimmed.length > searchMaxLength
        ? trimmed.substring(0, searchMaxLength)
        : trimmed;
    if (capped == state.search) {
      return true;
    }
    state = _with(
      search: capped,
      rows: const <DebtRow>[],
      total: 0,
      page: 0,
      hasMore: false,
      loadingMore: false,
      clearLoadMoreFailure: true,
    );
    return loadInitial();
  }

  /// صفحهٔ بعدی فهرست.
  ///
  /// شکست، ردیف‌های قبلی را نگه می‌دارد و [DebtsState.loadMoreFailure] را
  /// برای دکمهٔ تلاش دوباره می‌نشاند.
  Future<bool> loadMore() async {
    if (state.loading || state.loadingMore) {
      return false;
    }
    if (state.page > 0 && !state.hasMore) {
      return false;
    }
    final request = ++_epoch;
    final page = DebtPagination.nextPage(state.page);
    state = _with(loadingMore: true, clearLoadMoreFailure: true);
    try {
      final result = await ref
          .read(debtsRepositoryProvider)
          .list(search: state.search, page: page);
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = _with(
        rows: DebtPagination.appendPage(
          current: state.rows,
          incoming: result.items,
        ),
        total: result.total,
        totals: result.totals,
        page: page,
        hasMore: DebtPagination.hasMore(
          page: page,
          total: result.total,
          limit: DebtPagination.pageSize,
          received: result.items.length,
        ),
        loadingMore: false,
      );
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = _with(loadingMore: false, loadMoreFailure: failure);
      return false;
    } on Object catch (error) {
      if (!ref.mounted || request != _epoch) {
        return false;
      }
      state = _with(
        loadingMore: false,
        loadMoreFailure: ApiFailure.fromUnexpected(error),
      );
      return false;
    }
  }

  /// جزئیات یک بدهی؛ هر بار از نو از سرور.
  ///
  /// نسل درخواست نگه داشته می‌شود: پاسخ دیررس بدهی قبلی روی جزئیات تازه
  /// نمی‌نشیند و «پیدا نشد» جعلی نمی‌سازد.
  Future<bool> openDetail(String orderId) async {
    final request = ++_detailEpoch;
    state = _with(clearDetail: true, detailLoading: true);
    try {
      final detail = await ref.read(debtsRepositoryProvider).detail(orderId);
      if (!ref.mounted || request != _detailEpoch) {
        return false;
      }
      state = _with(detail: detail, detailLoading: false);
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted || request != _detailEpoch) {
        return false;
      }
      state = _with(detailLoading: false, detailFailure: failure);
      return false;
    } on Object catch (error) {
      if (!ref.mounted || request != _detailEpoch) {
        return false;
      }
      state = _with(
        detailLoading: false,
        detailFailure: ApiFailure.fromUnexpected(error),
      );
      return false;
    }
  }

  void clearDetail() {
    // پاسخ در جریان نباید بعد از بستن صفحه دوباره بنشیند.
    _detailEpoch += 1;
    state = _with(clearDetail: true);
  }

  /// تسویهٔ بخشی از یک بدهی.
  ///
  /// * تک‌نویس: تا وقتی [DebtsState.settling] است، فراخوانی دوم `false`
  ///   برمی‌گرداند و درخواست دومی نمی‌رود.
  /// * موفقیت: ردیف فهرست و جزئیات از پاسخ سرور وصله می‌شوند، بعد هر دو
  ///   بی‌صدا تازه می‌شوند. شکست این تازه‌سازی، شکست تسویه نیست.
  Future<bool> settle({required String orderId, required int amount}) async {
    if (state.settling) {
      return false;
    }
    state = _with(settling: true);
    try {
      final ledger = await ref
          .read(debtsRepositoryProvider)
          .settle(orderId: orderId, amount: amount);
      if (!ref.mounted) {
        return false;
      }
      state = _with(
        detail: _patchedDetail(state.detail, ledger),
        rows: <DebtRow>[for (final row in state.rows) row.withLedger(ledger)],
      );
      // `settling` تا پایان تازه‌سازی روشن می‌ماند: در این پنجره فیلد مبلغ
      // هنوز پاک نشده و شروع تسویهٔ دوم یعنی پرداخت دوباره.
      await _refreshAfterSettle(orderId);
      return true;
    } on ApiFailure catch (failure) {
      if (!ref.mounted) {
        return false;
      }
      state = _with(settleFailure: failure);
      return false;
    } on Object catch (error) {
      if (!ref.mounted) {
        return false;
      }
      state = _with(settleFailure: ApiFailure.fromUnexpected(error));
      return false;
    } finally {
      if (ref.mounted && state.settling) {
        state = _with(settling: false, settleFailure: state.settleFailure);
      }
    }
  }

  void clearSettleFailure() {
    state = _with();
  }

  /// بستن بنر خطای فهرست (بدون درخواست تازه).
  void clearFailure() {
    state = _with();
  }

  /// تازه‌سازی بی‌صدا بعد از تسویهٔ موفق.
  ///
  /// خطا نادیده گرفته می‌شود: پول قبلاً ثبت شده و فقط دادهٔ نمایشی کهنه
  /// می‌ماند؛ نشان دادن «تسویه ناموفق» درست نیست.
  Future<void> _refreshAfterSettle(String orderId) async {
    final repository = ref.read(debtsRepositoryProvider);
    final listEpoch = _epoch;
    final detailEpoch = _detailEpoch;
    // فقط اگر همان جزئیات هنوز باز است؛ بعد از بستن صفحه دوباره نمی‌نشانیم.
    if (state.detail?.debt.orderId == orderId) {
      try {
        final detail = await repository.detail(orderId);
        if (!ref.mounted) {
          return;
        }
        if (detailEpoch == _detailEpoch) {
          state = _with(detail: detail);
        }
      } on Object {
        // کهنه ماندن جزئیات، تسویهٔ ثبت‌شده را باطل نمی‌کند.
      }
    }
    try {
      final page = await repository.list(search: state.search);
      if (!ref.mounted) {
        return;
      }
      // جستجو/بارگذاری تازه‌ای در این فاصله شروع شده؛ پاسخ کهنه ننشیند.
      if (listEpoch != _epoch) {
        return;
      }
      state = _with(
        rows: page.items,
        total: page.total,
        totals: page.totals,
        page: 1,
        hasMore: DebtPagination.hasMore(
          page: 1,
          total: page.total,
          limit: DebtPagination.pageSize,
          received: page.items.length,
        ),
        clearLoadMoreFailure: true,
      );
    } on Object {
      // همان دلیل؛ فهرست بعدی با pull-to-refresh درست می‌شود.
    }
  }

  DebtDetail? _patchedDetail(DebtDetail? detail, DebtLedger ledger) =>
      detail != null && detail.debt.orderId == ledger.orderId
      ? detail.withLedger(ledger)
      : detail;

  /// نگه‌داشتن فیلدهای فعلی و تغییر فقط همان‌هایی که داده شده‌اند.
  ///
  /// مثل `OrdersController._with`: `failure`/`detailFailure`/`settleFailure`
  /// عمداً بدون «حفظ مقدار» هستند تا هر انتقالی که خطا نمی‌نشاند، خطای قبلی
  /// را پاک کند؛ برای نگه‌داشتن، صریحاً همان مقدار را بدهید.
  DebtsState _with({
    List<DebtRow>? rows,
    int? total,
    int? page,
    bool? hasMore,
    bool? loadingMore,
    ApiFailure? loadMoreFailure,
    bool clearLoadMoreFailure = false,
    String? search,
    DebtTotals? totals,
    bool? loading,
    ApiFailure? failure,
    DebtDetail? detail,
    bool clearDetail = false,
    bool? detailLoading,
    ApiFailure? detailFailure,
    bool? settling,
    ApiFailure? settleFailure,
  }) {
    return DebtsState(
      rows: rows ?? state.rows,
      total: total ?? state.total,
      page: page ?? state.page,
      hasMore: hasMore ?? state.hasMore,
      loadingMore: loadingMore ?? state.loadingMore,
      loadMoreFailure: clearLoadMoreFailure
          ? null
          : (loadMoreFailure ?? state.loadMoreFailure),
      search: search ?? state.search,
      totals: totals ?? state.totals,
      loading: loading ?? state.loading,
      failure: failure,
      detail: clearDetail ? null : (detail ?? state.detail),
      detailLoading: detailLoading ?? state.detailLoading,
      detailFailure: detailFailure,
      settling: settling ?? state.settling,
      settleFailure: settleFailure,
    );
  }
}
