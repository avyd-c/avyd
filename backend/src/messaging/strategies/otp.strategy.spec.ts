import { OtpStrategy } from './otp.strategy';

const CODE = '290053';

describe('OtpStrategy', () => {
  const strategy = new OtpStrategy();

  describe('sms', () => {
    it('keeps the vendor pattern text byte-identical', () => {
      const compiled = strategy.compile({
        channel: 'sms',
        kind: 'otp',
        address: { to: '+989123456789' },
        payload: { code: CODE, ttlMin: 3 },
      });

      // Contractual with the SMS vendor pattern — do not reword.
      expect(compiled.text).toBe(`کد تایید شما: ${CODE}\nاعتبار تا 3 دقیقه`);
      expect(compiled.data).toEqual({ code: CODE, ttlMin: 3 });
    });
  });

  describe('email', () => {
    it('builds a polished RTL email carrying the code and the TTL', () => {
      const compiled = strategy.compile({
        channel: 'email',
        kind: 'otp',
        address: { to: 'user@example.com' },
        payload: { code: CODE, ttlMin: 3 },
      });

      expect(compiled.subject).toBe('کد تأیید ورود به آوید');
      expect(compiled.text).toContain(CODE);
      expect(compiled.text).toContain('3 دقیقه');
      expect(compiled.html).toContain('dir="rtl"');
      expect(compiled.html).toContain('lang="fa"');
      expect(compiled.html).toContain(CODE);
      expect(compiled.html).toContain('آوید');
      // Code box is LTR so digits render in the right order.
      expect(compiled.html).toContain('dir="ltr"');
    });

    it('escapes the code before inlining it into html', () => {
      const compiled = strategy.compile({
        channel: 'email',
        kind: 'otp',
        address: { to: 'user@example.com' },
        payload: { code: '<b>123</b>', ttlMin: 3 },
      });

      expect(compiled.html).not.toContain('<b>123</b>');
      expect(compiled.html).toContain('&lt;b&gt;123&lt;/b&gt;');
    });
  });
});
