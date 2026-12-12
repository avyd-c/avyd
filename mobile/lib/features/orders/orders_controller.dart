import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:avyd_mobile/core/network/api_failure.dart';
import 'package:avyd_mobile/core/notifications/notification_center.dart';
import 'package:avyd_mobile/core/orders/order_board.dart';
import 'package:avyd_mobile/core/orders/order_models.dart';
import 'package:avyd_mobile/core/orders/orders_repository.dart';
import 'package:avyd_mobile/core/realtime/feed_poller.dart';
import 'package:avyd_mobile/core/realtime/orders_feed.dart';

/// گذرگاه اعلان درون‌برنامه‌ای — تک‌نمونهٔ اپ.
///
/// `NotificationCenter` خودش `Stream` است و state ندارد؛ provider فقط چرخهٔ
/// عمرش را نگه می‌دارد. صفحهٔ سفارش‌ها تازه‌ها را اینجا منتشر می‌کند و هر
/// صفحه‌ای که لازم داشته باشد گوش می‌دهد.
final notificationCenterProvider = Provider<NotificationCenter>((ref) {
  final center = NotificationCenter();
  ref.onDispose(() {
    unawaited(center.dispose());
  });
  return center;
});

// پیام `unawaited` از `dart:async` می‌آید؛ import صریح برای lint.

/// وضعیت تابلوی سفارش‌ها — فقط حافظه، هیچ‌چیز روی دیسک نمی‌رود.
///
/// عمداً `copyWith` ندارد (همان قاعدهٔ `SessionState`): هر انتقال از نو ساخته
/// می‌شود تا خطای کهنه جا نماند. فرم‌ها (جستجو، دلیل لغو) در ویجت می‌مانند، نه
/// اینجا — پس ۴۰۱ و بازگشت به لاگین چیزی را از دست نمی‌دهد.
class OrdersState extends Equatable {
  const OrdersState({
    this.orders = const <OrderFeedItem>[],
    this.total = 0,
    this.summary = OrderSummary.empty,
    this.watermark,
    this.hasMore = false,
    this.statusFilter = '',
    this.typeFilter = '',
    this.search = '',
    this.detail,
    this.detailLoading = false,
    this.statusChanging = '',
    this.loading = false,
    this.refreshing = false,
    this.failure,
    this.detailFailure,
    this.statusFailure,
    this.online = true,
    this.foreground = true,
    this.lastUpdatedAt,
    this.recentFresh = const <OrderFeedItem>[],
    this.freshCount = 0,
  });

  final List<OrderFeedItem> orders;
  final int total;
  final OrderSummary summary;
  final String? watermark;
  final bool hasMore;
  final String statusFilter;
  final String typeFilter;
  final String search;
  final OrderDetail? detail;
  final bool detailLoading;
  final String statusChanging;
  final bool loading;
  final bool refreshing;
  final ApiFailure? failure;
  final ApiFailure? detailFailure;
  final ApiFailure? statusFailure;
  final bool online;
  final bool foreground;
  final DateTime? lastUpdatedAt;
  final List<OrderFeedItem> recentFresh;
  final int freshCount;

  bool get changing => statusChanging.isNotEmpty;

  /// ۴۰۳ یعنی دروازهٔ پلن (نه نشست): بنر خطا باید راهنمای ارتقا هم نشان دهد.
  ///
  /// ۴۰۱ را اینترسپتور مدیریت می‌کند و به این state نمی‌رسد؛ ۴۰۳ تنها
  /// «اجازه ندارید»ی است که برای صاحب کسب‌وکار معنا دارد.
  bool get planLimited => failure?.statusCode == 403;

  @override
  List<Object?> get props => <Object?>[
    orders,
    total,
    summary,
    watermark,
    hasMore,
    statusFilter,
    typeFilter,
    search,
    detail,
    detailLoading,
    statusChanging,
    loading,
    refreshing,
    failure,
    detailFailure,
    statusFailure,
    online,
    foreground,
    lastUpdatedAt,
    recentFresh,
    freshCount,
  ];
}

final ordersControllerProvider =
    NotifierProvider<OrdersController, OrdersState>(OrdersController.new);

/// تابلوی زندهٔ سفارش‌ها — تنها منبع حقیقت صفحهٔ سفارش‌ها.
///
/// قرارداد مثل `SessionController`: متدها `bool` برمی‌گردانند (`false` یعنی
/// شکست و علتش در state)، UI هیچ‌وقت `try/catch` نمی‌بیند. پولر ۳۰ ثانیه‌ای
/// `GET /orders/feed` با همان قاعدهٔ `hasMore` وب است و در پس‌زمینه هیچ
/// درخواستی نمی‌زند (`orderCanPoll`).
class OrdersController extends Notifier<OrdersState> {
  late FeedPoller _poller;
  final NewOrderDetector _detector = NewOrderDetector();
  /// قدم جاری فید؛ بین پول‌ها می‌ماند و فقط با تغییر نشست پاک می‌شود.
  FeedWalk _walk = const FeedWalk();
  bool _started = false;
  int _sessionEpoch = 0;
  /// دور تازه‌سازی در جریان؛ درخواست دوم به جای شروع دوباره به آن می‌پیوندد.
  Future<bool>? _refreshInFlight;

  @override
  OrdersState build() {
    _poller = _newPoller();
    ref.onDispose(() => _poller.dispose());
    return const OrdersState();
  }

  FeedPoller _newPoller() => FeedPoller(
    onPoll: _poll,
    shouldPoll: () => orderCanPoll(
      foreground: state.foreground,
      online: state.online,
    ),
  );

  /// پاک‌کردن همهٔ state مالک قبلی هنگام تغییر نشست.
  void resetForSession() {
    _sessionEpoch += 1;
    _poller.dispose();
    _poller = _newPoller();
    _started = false;
    _detector.reset();
    // نشانه یا کِرسر نشست قبلی هرگز نباید به نشست بعدی برسد.
    _walk = const FeedWalk();
    state = const OrdersState();
  }

  /// شروع پولر. یک‌بار از صفحه صدا زده می‌شود.
  ///
  /// اولین poll فید، خودش خلاصه و تازه‌ترین سطرها را می‌آورد؛ فهرست و خلاصهٔ
  /// جداگانه در استارت، همان داده را دو بار می‌گرفت (#279).
  Future<void> start() async {
    if (_started) {
      return;
    }
    _started = true;
    state = _with(loading: state.orders.isEmpty);
    _poller.start();
  }

  /// بارگذاری فهرست (برای فیلتر). خلاصه فیلتر‌محور نیست، پس فقط وقتی لازم
  /// است خوانده می‌شود که صریحاً خواسته شود؛ فید آن را می‌آورد.
  Future<bool> loadInitial({bool includeSummary = true}) async {
    final epoch = _sessionEpoch;
    state = _with(loading: state.orders.isEmpty);
    try {
      final repository = ref.read(ordersRepositoryProvider);
      final list = await repository.list(
        status: state.statusFilter,
        type: state.typeFilter,
        search: state.search,
        page: 1,
        limit: OrderBoard.listPageSize,
      );
      if (epoch != _sessionEpoch) {
        return false;
      }
      var summary = state.summary;
      if (includeSummary) {
        try {
          summary = await repository.summary();
        } on ApiFailure {
          // خلاصه اگر نیامد، فهرست را خراب نمی‌کند — فید خلاصه را می‌آورد.
        }
        if (epoch != _sessionEpoch) {
          return false;
        }
      }
      final rows = <OrderFeedItem>[
        for (final detail in list.items)
          OrderFeedItem(
            id: detail.id,
            orderNumber: detail.orderNumber,
            type: detail.type,
            customerName: detail.customerName,
            status: detail.status,
            total: detail.total,
            createdAt: detail.createdAt,
            updatedAt: detail.updatedAt,
            table: detail.table,
          ),
      ];
      // گرم‌کردن تشخیص تازه با همین سطرها — وگرنه ورود به صفحه ۲۰ اعلان می‌دهد.
      _detector.reset();
      _detector.accept(rows, warmUp: true);
      state = _with(
        orders: rows,
        total: list.total,
        summary: summary,
        loading: false,
        refreshing: false,
        online: true,
        lastUpdatedAt: DateTime.now(),
      );
      return true;
    } on ApiFailure catch (failure) {
      if (epoch != _sessionEpoch) {
        return false;
      }
      final offline = failure.kind == FailureKind.offline;
      state = _with(
        loading: false,
        refreshing: false,
        failure: failure,
        online: offline ? false : state.online,
      );
      return false;
    }
  }

  /// تازه‌کردن دستی (دکمه، pull-to-refresh، بازگشت از پس‌زمینه).
  ///
  /// یک درخواست: فید هم خلاصه را دارد هم تازه‌ترین سطرها؛ فهرست جداگانه
  /// فقط یک پاسخ تکراری روی state می‌نوشت (#279).
  ///
  /// تک‌پروازی: کشیدن دوباره در حین اجرا همان Future را برمی‌گرداند، نه
  /// یک دور تازه؛ پس `refreshing` هم زودتر از پایان واقعی خاموش نمی‌شود.
  Future<bool> refresh() {
    final inFlight = _refreshInFlight;
    if (inFlight != null) {
      return inFlight;
    }
    final future = _refreshOnce();
    _refreshInFlight = future;
    return future.whenComplete(() => _refreshInFlight = null);
  }

  Future<bool> _refreshOnce() async {
    // بنر خطا هنگام تلاش دوباره ناپدید نشود؛ `_poll` در صورت شکست دوباره
    // همان failure را می‌نویسد.
    state = _with(refreshing: true, failure: state.failure);
    final outcome = await _poller.pollOnce();
    // `_poll` خودش failure را نوشته است؛ `_with` بدون پارامتر آن را پاک
    // می‌کند، پس صریحاً همان مقدار را نگه می‌داریم.
    state = _with(refreshing: false, failure: state.failure);
    return outcome == PollOutcome.ok;
  }

  /// تغییر فیلتر — فهرست دوباره از سرور می‌آید، فرم جستجو در ویجت می‌ماند.
  /// خلاصه مالک‌محور است و به فیلتر وابسته نیست، پس دوباره گرفته نمی‌شود.
  Future<bool> setFilters({
    String? status,
    String? type,
    String? search,
  }) async {
    state = _with(
      statusFilter: status ?? state.statusFilter,
      typeFilter: type ?? state.typeFilter,
      search: search ?? state.search,
    );
    return loadInitial(includeSummary: false);
  }

  /// جزئیات یک سفارش.
  Future<bool> selectOrder(String id) async {
    state = _with(detailLoading: true, detailFailure: null);
    try {
      final detail = await ref.read(ordersRepositoryProvider).detail(id);
      state = _with(detail: detail, detailLoading: false);
      return true;
    } on ApiFailure catch (failure) {
      // ۴۰۱ سراسری توسط اینترسپتور به لاگین می‌رود؛ اینجا فقط ثبت می‌شود و
      // فرم (دلیل لغو) در ویجت دست‌نخورده می‌ماند.
      state = _with(detailLoading: false, detailFailure: failure);
      return false;
    }
  }

  void clearDetail() {
    state = _with(detail: null, detailFailure: null, statusFailure: null);
  }

  /// تغییر وضعیت — فقط گذارهای `ownerAllowedNext` از UI می‌آیند.
  Future<bool> changeStatus({
    required String orderId,
    required String to,
    String? note,
  }) async {
    state = _with(statusChanging: to, statusFailure: null);
    try {
      final updated = await ref.read(ordersRepositoryProvider).changeStatus(
        orderId: orderId,
        to: to,
        note: note,
      );
      final patched = <OrderFeedItem>[
        for (final row in state.orders)
          if (row.id == updated.id)
            OrderFeedItem(
              id: updated.id,
              orderNumber: updated.orderNumber,
              type: updated.type,
              customerName: updated.customerName,
              status: updated.status,
              total: updated.total,
              createdAt: updated.createdAt,
              updatedAt: updated.updatedAt,
              table: updated.table,
            )
          else
            row,
      ];
      var summary = state.summary;
      try {
        summary = await ref.read(ordersRepositoryProvider).summary();
      } on ApiFailure {
        // خلاصهٔ کهنه بهتر از تابلوی خراب است.
      }
      final filtered = filterBoard(
        orders: patched,
        status: state.statusFilter,
        type: state.typeFilter,
        search: state.search,
      );
      state = _with(
        orders: filtered,
        detail: state.detail?.id == updated.id ? updated : state.detail,
        summary: summary,
        statusChanging: '',
        lastUpdatedAt: DateTime.now(),
      );
      return true;
    } on ApiFailure catch (failure) {
      state = _with(statusChanging: '', statusFailure: failure);
      return false;
    }
  }

  /// چرخهٔ عمر اپ — از `WidgetsBindingObserver` صفحه می‌آید.
  void setForeground(bool value) {
    if (state.foreground == value) {
      return;
    }
    state = _with(foreground: value);
    if (value) {
      // بازگشت به پیش‌زمینه: یک دور فوری، بدون انتظار فاصله.
      _poller.poke();
    }
  }

  /// وضعیت اتصال — از نتیجهٔ پول‌ها می‌آید + دکمهٔ تلاش دوباره.
  void setOnline(bool value) {
    if (state.online == value) {
      return;
    }
    state = _with(online: value);
    if (value) {
      _poller.poke();
    }
  }

  void clearFailure() {
    state = _with();
  }

  void clearStatusFailure() {
    state = _with(statusFailure: null);
  }

  void markFreshSeen() {
    if (state.recentFresh.isEmpty && state.freshCount == 0) {
      return;
    }
    state = _with(recentFresh: const <OrderFeedItem>[], freshCount: 0);
  }

  // ── پولینگ ────────────────────────────────────────────────────────────────

  Future<PollOutcome> _poll() async {
    final epoch = _sessionEpoch;
    final repository = ref.read(ordersRepositoryProvider);
    try {
      var walk = _walk;
      final coldStart = walk.since == null;
      OrderFeedPage? finalPage;
      OrderSummary? finalSummary;
      final allUpdated = <OrderFeedItem>[];
      final allFresh = <OrderFeedItem>[];
      var page = 0;
      while (true) {
        final query = feedWalkQuery(walk);
        // صفحهٔ اول قدم (بدون کِرسر) تنها صفحه‌ای است که سفارش «تازه» اعلام
        // می‌کند: سفارش تازه همیشه در صفحهٔ اول است و صفحه‌های بعد فقط ردیف
        // قدیمی‌تر دارند.
        final firstPage = query.cursorUpdatedAt == null;
        final result = await repository.feed(
          since: query.since,
          cursorUpdatedAt: query.cursorUpdatedAt,
          cursorId: query.cursorId,
          limit: FeedDefaults.pageSize,
        );
        if (epoch != _sessionEpoch) {
          return PollOutcome.ok;
        }
        final p = result.page;
        final warmUp = coldStart && page == 0;
        final fresh = _detector.accept(p.updated, warmUp: warmUp);
        allUpdated.addAll(p.updated);
        if (firstPage) {
          allFresh.addAll(fresh);
        }
        finalPage = p;
        finalSummary = result.summary ?? finalSummary;
        // صفحهٔ بعد همان since و کِرسر همین پاسخ را می‌فرستد، نه درخواست
        // تکراری صفحهٔ اول.
        walk = advanceWalk(walk, p);
        page += 1;
        if (!p.hasMore || page >= 10 || !walk.hasCursor) {
          break;
        }
      }
      _walk = walk;
      final merged = mergeFeedRows(
        current: state.orders,
        updated: dedupeFeedRows(allUpdated),
      );
      final filtered = filterBoard(
        orders: merged,
        status: state.statusFilter,
        type: state.typeFilter,
        search: state.search,
      );
      state = _with(
        orders: filtered,
        summary: finalSummary ?? state.summary,
        watermark: walk.since,
        hasMore: finalPage.hasMore,
        online: true,
        failure: null,
        loading: false,
        refreshing: false,
        lastUpdatedAt: DateTime.now(),
        recentFresh: allFresh,
        freshCount: allFresh.isEmpty
            ? state.freshCount
            : state.freshCount + allFresh.length,
      );
      return PollOutcome.ok;
    } on ApiFailure catch (failure) {
      if (epoch != _sessionEpoch) {
        return PollOutcome.ok;
      }
      if (failure.kind == FailureKind.offline) {
        state = _with(online: false, loading: false, refreshing: false);
        return PollOutcome.failed;
      }
      if (failure.kind == FailureKind.throttled) {
        state = _with(loading: false, refreshing: false);
        return PollOutcome.throttled;
      }
      // خطای پاسخ (۴۰۳ پلن، ۵۰۰، ۴۰۴، …) باید در state بماند تا صفحه
      // به‌جای «سفارشی نیست»، بنر خطا با تلاش دوباره نشان دهد.
      state = _with(loading: false, refreshing: false, failure: failure);
      // ۴۰۱ را اینترسپتور refresh می‌کند؛ اگر به اینجا رسید نشست مرده و
      // `SessionController` به لاگین می‌برد — فرم‌ها در ویجت می‌مانند.
      return PollOutcome.failed;
    }
  }

  OrdersState _with({
    List<OrderFeedItem>? orders,
    int? total,
    OrderSummary? summary,
    String? watermark,
    bool? hasMore,
    String? statusFilter,
    String? typeFilter,
    String? search,
    OrderDetail? detail,
    bool clearDetail = false,
    bool? detailLoading,
    String? statusChanging,
    bool? loading,
    bool? refreshing,
    ApiFailure? failure,
    ApiFailure? detailFailure,
    ApiFailure? statusFailure,
    bool? online,
    bool? foreground,
    DateTime? lastUpdatedAt,
    List<OrderFeedItem>? recentFresh,
    int? freshCount,
  }) {
    return OrdersState(
      orders: orders ?? state.orders,
      total: total ?? state.total,
      summary: summary ?? state.summary,
      watermark: watermark ?? state.watermark,
      hasMore: hasMore ?? state.hasMore,
      statusFilter: statusFilter ?? state.statusFilter,
      typeFilter: typeFilter ?? state.typeFilter,
      search: search ?? state.search,
      detail: clearDetail ? null : (detail ?? state.detail),
      detailLoading: detailLoading ?? state.detailLoading,
      statusChanging: statusChanging ?? state.statusChanging,
      loading: loading ?? state.loading,
      refreshing: refreshing ?? state.refreshing,
      online: online ?? state.online,
      foreground: foreground ?? state.foreground,
      lastUpdatedAt: lastUpdatedAt ?? state.lastUpdatedAt,
      recentFresh: recentFresh ?? state.recentFresh,
      freshCount: freshCount ?? state.freshCount,
      failure: failure,
      detailFailure: detailFailure,
      statusFailure: statusFailure,
    );
  }
}
