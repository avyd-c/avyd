import 'package:avyd_mobile/features/auth/login_screen.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('loginFieldInput', () {
    test('phone step asks for the phone number and continues', () {
      final input = loginFieldInput(LoginStep.phone);

      expect(input.autofillHints, <String>[AutofillHints.telephoneNumber]);
      expect(input.textInputAction, TextInputAction.next);
    });

    test('password step asks the password manager and submits', () {
      final input = loginFieldInput(LoginStep.password);

      expect(input.autofillHints, <String>[AutofillHints.password]);
      expect(input.textInputAction, TextInputAction.done);
    });

    test('OTP step accepts the SMS code and submits', () {
      final input = loginFieldInput(LoginStep.otp);

      expect(input.autofillHints, <String>[AutofillHints.oneTimeCode]);
      expect(input.textInputAction, TextInputAction.done);
    });
  });
}
