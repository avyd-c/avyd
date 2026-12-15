import { OrderStrategy } from './order.strategy';

describe('OrderStrategy', () => {
  const strategy = new OrderStrategy();

  const payload = {
    orderNumber: 'A-1001',
    customerName: 'علی',
    total: 360000,
    orderType: 'dine_in',
    table: 'T-4',
  };

  describe('sms', () => {
    it('names the order, the customer, the type, the table and the total', () => {
      const compiled = strategy.compile({
        channel: 'sms',
        kind: 'transactional',
        address: { to: '09120000000' },
        payload,
      });

      expect(compiled.text).toBe(
        [
          'سفارش جدید ثبت شد',
          'شماره سفارش: A-1001',
          'مشتری: علی',
          'نوع سفارش: حضوری - میز: T-4',
          'مبلغ کل: 360000 تومان',
        ].join('\n'),
      );
    });

    // The transactional vendor template needs the bare body; a `data.code` here
    // would route it through the OTP endpoint, and a URL would be a dead link
    // in a text the owner reads on the floor.
    it('compiles to text only — no vendor code payload and no link', () => {
      const compiled = strategy.compile({
        channel: 'sms',
        kind: 'transactional',
        address: { to: '09120000000' },
        payload,
      });

      expect(compiled.data).toBeUndefined();
      expect(compiled.subject).toBeUndefined();
      expect(compiled.html).toBeUndefined();
      expect(compiled.text).not.toContain('http');
      expect(compiled.text).not.toContain('www.');
    });

    it('labels every order type the machine can store', () => {
      const cases: [string, string][] = [
        ['dine_in', 'حضوری'],
        ['takeaway', 'بیرون‌بر'],
        ['delivery', 'ارسال'],
      ];

      for (const [orderType, label] of cases) {
        const compiled = strategy.compile({
          channel: 'sms',
          kind: 'transactional',
          address: { to: '09120000000' },
          payload: { ...payload, orderType, table: '' },
        });
        expect(compiled.text).toContain(`نوع سفارش: ${label}`);
      }
    });

    // A takeaway order has no table, and an empty clause would read as a bug
    // to the owner receiving it.
    it('omits the table clause when the order has no table', () => {
      const compiled = strategy.compile({
        channel: 'sms',
        kind: 'transactional',
        address: { to: '09120000000' },
        payload: { ...payload, orderType: 'takeaway', table: '' },
      });

      expect(compiled.text).toContain('نوع سفارش: بیرون‌بر');
      expect(compiled.text).not.toContain('میز');
    });

    it('still names the order when the payload arrives empty', () => {
      const compiled = strategy.compile({
        channel: 'sms',
        kind: 'transactional',
        address: { to: '09120000000' },
        payload: {},
      });

      expect(compiled.text).toContain('سفارش جدید ثبت شد');
      expect(compiled.text).toContain('مبلغ کل: 0 تومان');
    });

    it('prints a non-numeric total as zero rather than "NaN تومان"', () => {
      const compiled = strategy.compile({
        channel: 'sms',
        kind: 'transactional',
        address: { to: '09120000000' },
        payload: { ...payload, total: 'free' },
      });

      expect(compiled.text).toContain('مبلغ کل: 0 تومان');
      expect(compiled.text).not.toContain('NaN');
    });
  });

  describe('email', () => {
    it('builds an RTL branded email carrying the same facts', () => {
      const compiled = strategy.compile({
        channel: 'email',
        kind: 'transactional',
        address: { to: 'owner@example.com' },
        payload,
      });

      expect(compiled.subject).toBe('سفارش جدید: A-1001');
      expect(compiled.text).toContain('شماره سفارش: A-1001');
      expect(compiled.text).toContain('مشتری: علی');
      expect(compiled.text).toContain('مبلغ کل: 360000 تومان');
      expect(compiled.html).toContain('dir="rtl"');
      expect(compiled.html).toContain('A-1001');
      expect(compiled.html).toContain('علی');
    });

    it('escapes the customer name before inlining it into html', () => {
      const compiled = strategy.compile({
        channel: 'email',
        kind: 'transactional',
        address: { to: 'owner@example.com' },
        payload: { ...payload, customerName: '<script>alert(1)</script>' },
      });

      expect(compiled.html).not.toContain('<script>');
      expect(compiled.html).toContain('&lt;script&gt;');
    });

    it('falls back to the sms body for a channel with no template', () => {
      const compiled = strategy.compile({
        channel: 'sms' as const,
        kind: 'promotion' as const,
        address: { to: 'device-1' },
        payload,
      });

      expect(compiled.text).toContain('سفارش جدید ثبت شد');
      expect(compiled.subject).toBeUndefined();
      expect(compiled.html).toBeUndefined();
    });
  });

  describe('push', () => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/1',
      p256dh: 'p1',
      auth: 'a1',
    };

    it('keeps the order-created wording and shape when no event title is sent', () => {
      const compiled = strategy.compile({
        channel: 'push',
        kind: 'transactional',
        address: { to: subscription.endpoint },
        payload: { ...payload, subscription },
      });

      expect(compiled.subject).toBe('آوید — سفارش جدید');
      expect(compiled.text).toContain('سفارش جدید ثبت شد');
      // Old shape: only the subscription is forwarded to the adapter.
      expect(compiled.data).toEqual({ subscription });
    });

    it('forwards an event title, body, collapse tag and deep-link data', () => {
      const compiled = strategy.compile({
        channel: 'push',
        kind: 'transactional',
        address: { to: subscription.endpoint },
        payload: {
          title: 'سفارش آماده شد',
          body: 'سفارش A-1001 آماده تحویل است.',
          tag: 'order-ord1',
          data: { orderId: 'ord1' },
          subscription,
        },
      });

      expect(compiled.subject).toBe('سفارش آماده شد');
      expect(compiled.text).toBe('سفارش A-1001 آماده تحویل است.');
      expect(compiled.data).toEqual({
        subscription,
        tag: 'order-ord1',
        data: { orderId: 'ord1' },
      });
    });

    it('sends an empty subscription object when the payload has none', () => {
      const compiled = strategy.compile({
        channel: 'push',
        kind: 'transactional',
        address: { to: 'https://fcm.googleapis.com/1' },
        payload: { title: 't', body: 'b' },
      });

      // The adapter rejects this with `push_invalid_subscription`; the
      // strategy still never throws on a malformed payload.
      expect(compiled.data).toEqual({ subscription: {} });
    });
  });

  describe('fcm', () => {
    it('forwards the event title, body, collapse tag and deep-link data', () => {
      const compiled = strategy.compile({
        channel: 'fcm',
        kind: 'transactional',
        address: { to: 'device-token' },
        payload: {
          title: 'سفارش آماده شد',
          body: 'سفارش A-1001 آماده تحویل است.',
          tag: 'order-ord1',
          data: { orderId: 'ord1', status: 'ready' },
        },
      });

      expect(compiled.subject).toBe('سفارش آماده شد');
      expect(compiled.text).toBe('سفارش A-1001 آماده تحویل است.');
      // FCM owns delivery to the device token: no web-push subscription is
      // compiled into the native payload.
      expect(compiled.data).toEqual({
        tag: 'order-ord1',
        data: { orderId: 'ord1', status: 'ready' },
      });
    });

    it('keeps the order-created wording when no event title is sent', () => {
      const compiled = strategy.compile({
        channel: 'fcm',
        kind: 'transactional',
        address: { to: 'device-token' },
        payload,
      });

      expect(compiled.subject).toBe('آوید — سفارش جدید');
      expect(compiled.text).toContain('سفارش جدید ثبت شد');
      expect(compiled.data).toEqual({});
    });
  });
});
