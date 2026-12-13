import 'package:avyd_mobile/core/debts/debt_models.dart';
import 'package:avyd_mobile/core/debts/debt_pagination.dart';
import 'package:avyd_mobile/core/network/api_client.dart';
import 'package:avyd_mobile/core/network/api_response.dart';
import 'package:avyd_mobile/core/network/endpoints.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// دسترسی به دفتر بدهی مشتری (#226) — تنها جایی که مسیرهای `/order/debt`
/// صدا زده می‌شوند.
///
/// بدنه‌ها دقیقاً همان DTO بک‌اندند (`forbidNonWhitelisted` هر فیلد اضافه را
/// ۴۰۰ می‌کند): فهرست فقط `page/limit/search` و تسویه فقط `orderId/amount`.
final debtsRepositoryProvider = Provider<DebtsRepository>(
  (ref) => DebtsRepository(ref.watch(apiClientProvider)),
);

class DebtsRepository {
  const DebtsRepository(this._client);

  final ApiClient _client;

  /// `GET /order/debt` — فهرست صفحه‌ای با جستجوی اختیاری.
  Future<DebtPage> list({
    String search = '',
    int page = 1,
    int limit = DebtPagination.pageSize,
  }) async {
    final trimmed = search.trim();
    final response = await _client.get<DebtPage>(
      Endpoints.debts,
      query: <String, String>{
        'page': '$page',
        'limit': '$limit',
        if (trimmed.isNotEmpty) 'search': trimmed,
      },
      decode: (raw) => DebtPage.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `GET /order/debt/:orderId` — دفتر + خلاصهٔ سفارش + تاریخچه.
  Future<DebtDetail> detail(String orderId) async {
    final response = await _client.get<DebtDetail>(
      Endpoints.debtOf(orderId),
      decode: (raw) => DebtDetail.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }

  /// `POST /order/debt/settle` — بدنه دقیقاً `{ orderId, amount }`.
  ///
  /// `amount` عدد صحیح ریالی است؛ کسری پول در دفتر وجود ندارد.
  Future<DebtLedger> settle({
    required String orderId,
    required int amount,
  }) async {
    final response = await _client.post<DebtLedger>(
      Endpoints.settleDebt,
      body: <String, dynamic>{'orderId': orderId, 'amount': amount},
      decode: (raw) => DebtLedger.fromJson(asJsonMap(raw)),
    );
    return response.requireData();
  }
}
