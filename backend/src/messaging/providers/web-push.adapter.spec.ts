import { ConfigService } from '@nestjs/config';
import { WebPushAdapter } from './web-push.adapter';

describe('WebPushAdapter', () => {
  let adapter: WebPushAdapter;
  let config: Partial<Record<string, string>>;

  function setup(cfg: Partial<Record<string, string>> = {}) {
    config = { ...cfg };
    const configService = {
      get: jest.fn((key: string) => config[key]),
    } as unknown as ConfigService;
    adapter = new WebPushAdapter(configService);
    return { adapter, configService };
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('push_not_configured', () => {
    it('returns push_not_configured when VAPID_PUBLIC_KEY is missing', async () => {
      const { adapter } = setup({
        VAPID_PRIVATE_KEY: 'priv',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_not_configured');
    });

    it('returns push_not_configured when VAPID_PRIVATE_KEY is missing', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_not_configured');
    });

    it('returns push_not_configured when VAPID_SUBJECT is missing', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
      });
      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_not_configured');
    });
  });

  describe('push_invalid_subscription', () => {
    it('returns push_invalid_subscription when endpoint is missing', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      const result = await adapter.send(
        { text: 'test', data: { subscription: { p256dh: 'dA', auth: 'dA' } } },
        { to: 'https://fcm.example.com/abc' },
      );
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_invalid_subscription');
    });

    it('returns push_invalid_subscription when p256dh is missing', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_invalid_subscription');
    });

    it('returns push_invalid_subscription when auth is missing', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_invalid_subscription');
    });
  });

  describe('network errors', () => {
    it('returns push_network_error when fetch throws', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY:
          'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        VAPID_PRIVATE_KEY: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      // Mock fetch to throw
      global.fetch = jest.fn().mockRejectedValue(new Error('ENOTFOUND'));

      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_network_error');
    });

    it('returns push_network_error when fetch aborts on timeout', async () => {
      const { adapter } = setup({
        VAPID_PUBLIC_KEY:
          'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        VAPID_PRIVATE_KEY: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
        VAPID_SUBJECT: 'mailto:test@example.com',
      });
      global.fetch = jest
        .fn()
        .mockImplementation(() =>
          Promise.reject(new DOMException('Aborted', 'AbortError')),
        );

      const result = await adapter.send(
        {
          text: 'test',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      );

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_network_error');
    });
  });

  describe('HTTP error mapping', () => {
    // Valid base64url-encoded P-256 keys for testing
    const validKeys = {
      VAPID_PUBLIC_KEY:
        'BPPFI3JnwfMXOV40O8SuZEDp_Fq5stRFlhgBHroFEHDFw9BKuE__RnsUMbuwV3nSxKjpkaNERuqajVdUiD5Hodc',
      VAPID_PRIVATE_KEY: 'qeg36Daxe3BISk-qzwoRwEopKQRRr4D9Jgf9qS8Aygk',
      VAPID_SUBJECT: 'mailto:test@example.com',
    };

    // Valid subscription keys for testing
    const validSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      p256dh:
        'BEjn7HnigSNpusz-0a8hi3gpI8JqNhu4iuJHOmjvg2PQFmD3U0SHPNv19zYMMPWaPGELO8WzArw29lKdbQZXOvQ',
      auth: 'QkJCQkJCQkJCQkJCQkJCQg',
    };

    it('returns push_http_404 for 404 response', async () => {
      const { adapter } = setup(validKeys);
      global.fetch = jest
        .fn()
        .mockResolvedValue({ ok: false, status: 404, headers: new Headers() });

      const result = await adapter.send(
        { text: 'test', data: { subscription: validSub } },
        { to: 'https://fcm.example.com/abc' },
      );

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_http_404');
    });

    it('returns push_http_410 for 410 response', async () => {
      const { adapter } = setup(validKeys);
      global.fetch = jest
        .fn()
        .mockResolvedValue({ ok: false, status: 410, headers: new Headers() });

      const result = await adapter.send(
        { text: 'test', data: { subscription: validSub } },
        { to: 'https://fcm.example.com/abc' },
      );

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_http_410');
    });

    it('returns push_http_500 for 500 response', async () => {
      const { adapter } = setup(validKeys);
      global.fetch = jest
        .fn()
        .mockResolvedValue({ ok: false, status: 500, headers: new Headers() });

      const result = await adapter.send(
        { text: 'test', data: { subscription: validSub } },
        { to: 'https://fcm.example.com/abc' },
      );

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_http_500');
    });
  });

  describe('success case', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
    const validKeys = {
      VAPID_PUBLIC_KEY:
        'BPPFI3JnwfMXOV40O8SuZEDp_Fq5stRFlhgBHroFEHDFw9BKuE__RnsUMbuwV3nSxKjpkaNERuqajVdUiD5Hodc',
      VAPID_PRIVATE_KEY: 'qeg36Daxe3BISk-qzwoRwEopKQRRr4D9Jgf9qS8Aygk',
      VAPID_SUBJECT: 'mailto:test@example.com',
    };

    const validSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      p256dh:
        'BEjn7HnigSNpusz-0a8hi3gpI8JqNhu4iuJHOmjvg2PQFmD3U0SHPNv19zYMMPWaPGELO8WzArw29lKdbQZXOvQ',
      auth: 'QkJCQkJCQkJCQkJCQkJCQg',
    };

    it('returns success=true on 201', async () => {
      const { adapter } = setup(validKeys);
      global.fetch = jest
        .fn()
        .mockResolvedValue({ ok: true, status: 201, headers: new Headers() });

      const result = await adapter.send(
        { text: 'test', data: { subscription: validSub } },
        { to: 'https://fcm.example.com/abc' },
      );

      expect(result.success).toBe(true);
    });

    it('includes headers: TTL, Topic, Content-Encoding, Authorization', async () => {
      const { adapter } = setup(validKeys);
      const fetchMock = jest
        .fn()
        .mockResolvedValue({ ok: true, status: 201, headers: new Headers() });
      global.fetch = fetchMock;

      await adapter.send(
        { text: 'test', data: { subscription: validSub } },
        { to: 'https://fcm.example.com/abc' },
      );

      const call = fetchMock.mock.calls[0];
      const headers = call[1]?.headers;
      expect(headers).toBeDefined();
      expect(headers['Content-Encoding']).toBe('aes128gcm');
      expect(headers['TTL']).toBe('3600');
      expect(headers['Topic']).toBe('avyd-order');
      expect(headers['Authorization']).toContain('vapid t=');
      expect(headers['Authorization']).toContain('k=');
    });
  });
  /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
});
