import { firstValueFrom, of } from 'rxjs';
import { ResponseInterceptor } from './response.interceptor';
import { ResponseFactory } from '../response/response.factory';
import { MessageResult } from '../response/result';

function setup() {
  // Identity translation: assertions stay on keys, never on sentences.
  const i18n = { t: jest.fn((key: string) => key) };
  const results = new ResponseFactory();
  const interceptor = new ResponseInterceptor(i18n as never);
  return { interceptor, results, i18n };
}

function run(interceptor: ResponseInterceptor, value: unknown) {
  const context = {
    getHandler: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ method: 'GET' }) }),
  } as never;
  const next = { handle: () => of(value) } as never;
  return firstValueFrom(interceptor.intercept(context, next));
}

describe('ResponseInterceptor', () => {
  describe('Result inputs', () => {
    it('maps data with the global success key', async () => {
      const { interceptor, results } = setup();

      const out = await run(interceptor, results.data({ id: 'x' }));

      expect(out).toEqual({
        statusCode: 200,
        success: true,
        message: 'common.operation_successful',
        data: { id: 'x' },
      });
    });

    it('renders a message key instead of passing it through', async () => {
      const { interceptor, results, i18n } = setup();

      const out = await run(
        interceptor,
        results.message({ id: 'x' }, 'order.order_created'),
      );

      expect(i18n.t).toHaveBeenCalledWith('order.order_created');
      expect(out.message).toBe('order.order_created');
      expect(out.data).toEqual({ id: 'x' });
    });

    it('never re-wraps a MessageResult that already has data', async () => {
      const { interceptor } = setup();
      const result = new MessageResult({ id: 'x' }, 'order.order_created');

      const out = await run(interceptor, result);

      expect(out.data).toEqual({ id: 'x' });
      expect(out).not.toHaveProperty('meta');
    });

    it('hoists a list into data plus pagination meta', async () => {
      const { interceptor, results } = setup();

      const out = await run(
        interceptor,
        results.paginated(['a', 'b'], 2, 10, 25),
      );

      expect(out.data).toEqual(['a', 'b']);
      expect(out.meta).toMatchObject({
        page: 2,
        limit: 10,
        total: 25,
        totalPages: 3,
      });
    });

    it('answers message-only with a null data key', async () => {
      const { interceptor, results } = setup();

      const out = await run(interceptor, results.messageOnly('auth.logout'));

      expect(out.message).toBe('auth.logout');
      expect(out.data).toBeNull();
    });
  });

  describe('legacy inputs', () => {
    it('uses a bare string as the message', async () => {
      const { interceptor } = setup();

      const out = await run(interceptor, 'خروج با موفقیت انجام شد');

      expect(out.message).toBe('خروج با موفقیت انجام شد');
      expect(out.data).toBeNull();
    });

    it('extracts a { data, message } pair instead of echoing the wrapper', async () => {
      const { interceptor } = setup();

      const out = await run(interceptor, {
        data: { user: 'u' },
        message: 'auth.login_success',
      });

      expect(out.message).toBe('auth.login_success');
      expect(out.data).toEqual({ user: 'u' });
    });

    it('normalises a hand-built envelope missing the data key', async () => {
      const { interceptor } = setup();

      const out = await run(interceptor, {
        message: 'auth.password_updated',
        statusCode: 200,
        success: true,
      });

      expect(out).toEqual({
        statusCode: 200,
        success: true,
        message: 'auth.password_updated',
        data: null,
      });
    });

    it('wraps a null return with the default message instead of throwing', async () => {
      const { interceptor } = setup();

      const out = await run(interceptor, null);

      expect(out.message).toBe('common.operation_successful');
      expect(out.data).toBeNull();
    });
  });
});
