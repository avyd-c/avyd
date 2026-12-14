import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// آداپتر جعلی Dio که هر درخواست را نگه می‌دارد تا مسیر/query/بدنه سنجیده
/// شود. هیچ شبکهٔ واقعی در کار نیست.
class RecordingAdapter implements HttpClientAdapter {
  RecordingAdapter(this.handler);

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

/// پاسخ JSON با کد وضعیت دلخواه.
ResponseBody jsonResponse(Object? body, {int statusCode = 200}) =>
    ResponseBody.fromString(
      jsonEncode(body),
      statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );

/// پوشش موفق بک‌اند: `{success, message, statusCode, data}`.
Map<String, dynamic> envelope(Object? data) => <String, dynamic>{
  'success': true,
  'message': 'ok',
  'statusCode': 200,
  'data': data,
};
