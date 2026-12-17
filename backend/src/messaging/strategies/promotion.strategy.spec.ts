import { PromotionStrategy } from './promotion.strategy';

describe('PromotionStrategy', () => {
  const strategy = new PromotionStrategy();

  it('builds an RTL branded email with a CTA when a url is given', () => {
    const compiled = strategy.compile({
      channel: 'email',
      kind: 'promotion',
      address: { to: 'user@example.com' },
      payload: {
        title: 'پیشنهاد ویژه',
        body: '۲۰٪ تخفیف امروز',
        url: 'https://avyd.ir/off',
      },
    });

    expect(compiled.subject).toBe('پیشنهاد ویژه');
    expect(compiled.text).toContain('مشاهده: https://avyd.ir/off');
    expect(compiled.html).toContain('dir="rtl"');
    expect(compiled.html).toContain('پیشنهاد ویژه');
    expect(compiled.html).toContain('۲۰٪ تخفیف امروز');
    expect(compiled.html).toContain('https://avyd.ir/off');
  });

  it('escapes title, body and url before inlining them into html', () => {
    const compiled = strategy.compile({
      channel: 'email',
      kind: 'promotion',
      address: { to: 'user@example.com' },
      payload: {
        title: '<script>',
        body: '<b>x</b>',
        url: 'https://example.test/?q="x"',
      },
    });

    expect(compiled.html).not.toContain('<script>');
    expect(compiled.html).not.toContain('<b>x</b>');
    expect(compiled.html).toContain('&lt;script&gt;');
  });

  it('compiles a push promotion with the title as subject and the subscription in data', () => {
    // WebPushAdapter encrypts to `data.subscription` and titles the
    // notification from `subject`; dropping either makes every campaign push
    // fail as `push_invalid_subscription` or arrive as the app-name fallback.
    const subscription = {
      endpoint: 'https://push.example/x',
      p256dh: 'p',
      auth: 'a',
    };

    const compiled = strategy.compile({
      channel: 'push',
      kind: 'promotion',
      address: { to: subscription.endpoint },
      payload: { title: 'پیشنهاد ویژه', body: '۲۰٪ تخفیف', subscription },
    });

    expect(compiled.subject).toBe('پیشنهاد ویژه');
    expect(compiled.data).toEqual({
      title: 'پیشنهاد ویژه',
      body: '۲۰٪ تخفیف',
      url: undefined,
      subscription,
    });
  });
});
