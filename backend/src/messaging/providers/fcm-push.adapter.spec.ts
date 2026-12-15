import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateKeyPairSync } from 'crypto';
import { FcmPushAdapter } from './fcm-push.adapter';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL =
  'https://fcm.googleapis.com/v1/projects/avyd-test/messages:send';

// One real RSA key for the whole file: the adapter signs a real RS256 JWT, so
// mocking `crypto` would test the mock instead of the signature.
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function jsonResponse(
  body: unknown,
  init: { ok?: boolean; status?: number } = {},
) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: () => Promise.resolve(body),
  };
}

function tokenResponse(accessToken = 'ya29.cached-token', expiresIn = 3600) {
  return jsonResponse({
    access_token: accessToken,
    expires_in: expiresIn,
    token_type: 'Bearer',
  });
}

function sendResponse(
  body: unknown = { name: 'projects/avyd-test/messages/1' },
  status = 200,
) {
  return jsonResponse(body, { ok: status >= 200 && status < 300, status });
}

function calledUrls(fetchMock: jest.Mock): string[] {
  return (fetchMock.mock.calls as unknown[][]).map((call) => String(call[0]));
}

function tokenCalls(fetchMock: jest.Mock): number {
  return calledUrls(fetchMock).filter((url) => url === TOKEN_URL).length;
}

const content = {
  subject: 'سفارش آماده شد',
  text: 'سفارش A-1001 آماده تحویل است.',
  data: { tag: 'order-ord1', data: { orderId: 'ord1', status: 'ready' } },
};
const address = { to: 'device-token-abcdefghijklmnop' };

function setup(env: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    FCM_PROJECT_ID: 'avyd-test',
    FCM_CLIENT_EMAIL: 'sender@avyd-test.iam.gserviceaccount.com',
    // The real value is multi-line PEM; a .env line stores newlines escaped.
    FCM_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n'),
    ...env,
  };
  const configService = {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
  const adapter = new FcmPushAdapter(configService);
  const fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  return { adapter, fetchMock, configService };
}

describe('FcmPushAdapter', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('configuration', () => {
    it('reports push_not_configured and touches no network when a credential is missing', async () => {
      const { adapter, fetchMock } = setup({ FCM_PRIVATE_KEY: '' });

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_not_configured');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('unescapes literal \\n in the private key so the RS256 signature works', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());

      const result = await adapter.send(content, address);

      expect(result.success).toBe(true);
    });
  });

  describe('send', () => {
    it('delivers notification+data to one token and returns the FCM message name', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());

      const result = await adapter.send(content, address);

      expect(result).toEqual({
        success: true,
        providerMessageId: 'projects/avyd-test/messages/1',
      });
      expect(calledUrls(fetchMock)).toEqual([TOKEN_URL, SEND_URL]);
      const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
      const body = JSON.parse(init.body as string) as {
        message: {
          token: string;
          notification: { title: string; body: string };
          data: Record<string, string>;
          android: { notification: { tag: string } };
        };
      };
      expect(body.message.token).toBe(address.to);
      expect(body.message.notification).toEqual({
        title: content.subject,
        body: content.text,
      });
      expect(body.message.data).toEqual({ orderId: 'ord1', status: 'ready' });
      expect(body.message.android).toEqual({
        notification: { tag: 'order-ord1' },
      });
    });

    it('stringifies non-string data values because FCM data is a string map', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());
      const payload = {
        subject: 't',
        text: 'b',
        data: { data: { total: 360000, ids: ['a'] } },
      };

      await adapter.send(payload, address);

      const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
      const body = JSON.parse(init.body as string) as {
        message: { data: Record<string, string> };
      };
      expect(body.message.data).toEqual({ total: '360000', ids: '["a"]' });
    });

    it('sends an empty data map when the event carries no deep-link data', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());

      await adapter.send({ text: 'b' }, address);

      const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
      const body = JSON.parse(init.body as string) as {
        message: {
          data: Record<string, string>;
          notification: { title: string };
        };
      };
      expect(body.message.data).toEqual({});
      // A notification without a title is rejected by the Android SDK.
      expect(body.message.notification.title).toBe('آوید');
    });

    it('returns push_http_500 when FCM rejects the send', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(
        sendResponse({ error: { status: 'INTERNAL', message: 'boom' } }, 500),
      );

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_http_500');
    });

    it('returns push_network_error when the send fetch throws', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockRejectedValueOnce(new Error('ENOTFOUND'));

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_network_error');
    });

    it('returns push_network_error when the token fetch throws', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_network_error');
    });

    it('returns push_auth_failed when the token endpoint rejects the service account', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ error: 'invalid_grant' }, { ok: false, status: 400 }),
      );

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_auth_failed');
    });

    it('returns push_unregistered for an UNREGISTERED error so the caller can revoke the device', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(
        sendResponse(
          {
            error: {
              status: 'NOT_FOUND',
              message: 'Requested entity was not found.',
              details: [{ errorCode: 'UNREGISTERED' }],
            },
          },
          404,
        ),
      );

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_unregistered');
    });

    it('does not treat a bare 404 as a dead token', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(
        sendResponse({ error: { status: 'NOT_FOUND' } }, 404),
      );

      const result = await adapter.send(content, address);

      // A wrong FCM_PROJECT_ID answers 404 for the project path: the caller
      // revokes on push_unregistered, so a bare 404 must stay an HTTP failure.
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_http_404');
    });

    it('returns push_invalid_token when the address carries no device token', async () => {
      const { adapter, fetchMock } = setup();

      const result = await adapter.send(content, { to: '' });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_invalid_token');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns push_auth_failed when the token endpoint answers without a token', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(jsonResponse({ expires_in: 3600 }));

      const result = await adapter.send(content, address);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('push_auth_failed');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('treats a NOT_FOUND status as unregistered even without the error code', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(
        sendResponse({ error: { status: 'NOT_FOUND' } }, 400),
      );

      const result = await adapter.send(content, address);

      expect(result.error?.code).toBe('push_unregistered');
    });

    it('does not treat another 400 as unregistered', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(
        sendResponse(
          {
            error: {
              status: 'INVALID_ARGUMENT',
              details: [{ errorCode: 'INVALID_ARGUMENT' }],
            },
          },
          400,
        ),
      );

      const result = await adapter.send(content, address);

      expect(result.error?.code).toBe('push_http_400');
    });

    it('never logs the device token or the private key', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn');
      warn.mockImplementation(() => undefined);
      const debug = jest.spyOn(Logger.prototype, 'debug');
      debug.mockImplementation(() => undefined);
      const error = jest.spyOn(Logger.prototype, 'error');
      error.mockImplementation(() => undefined);
      const log = jest.spyOn(Logger.prototype, 'log');
      log.mockImplementation(() => undefined);
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(
        sendResponse({ error: { status: 'INTERNAL' } }, 500),
      );

      await adapter.send(content, {
        to: 'super-secret-device-token-1234567890',
      });

      const logged = JSON.stringify([
        warn.mock.calls,
        debug.mock.calls,
        error.mock.calls,
        log.mock.calls,
      ]);
      expect(logged).not.toContain('super-secret-device-token');
      // Not even the last four characters `maskPhone` would keep.
      expect(logged).not.toContain('7890');
      expect(logged).not.toContain('PRIVATE KEY');
    });
  });

  describe('access token', () => {
    it('caches the OAuth token across sends instead of fetching one per message', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());

      await adapter.send(content, address);
      await adapter.send(content, address);

      expect(tokenCalls(fetchMock)).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('falls back to one hour when the token response omits expires_in', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ access_token: 'no-expiry' }),
      );
      fetchMock.mockResolvedValueOnce(sendResponse());
      fetchMock.mockResolvedValueOnce(sendResponse());

      await adapter.send(content, address);
      await adapter.send(content, address);

      // Cached with the fallback TTL: the second send reuses the token.
      expect(tokenCalls(fetchMock)).toBe(1);
    });

    it('refreshes the token once it expires', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse('token-1'));
      fetchMock.mockResolvedValueOnce(sendResponse());
      fetchMock.mockResolvedValueOnce(tokenResponse('token-2'));
      fetchMock.mockResolvedValueOnce(sendResponse());

      await adapter.send(content, address);
      now.mockReturnValue(1_000_000 + 3_600_000);
      await adapter.send(content, address);

      expect(tokenCalls(fetchMock)).toBe(2);
      const [, init] = fetchMock.mock.calls[3] as [string, RequestInit];
      const headers = init.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer token-2');
    });

    it('shares one in-flight token request between concurrent sends', async () => {
      const { adapter, fetchMock } = setup();
      let resolveToken!: (value: unknown) => void;
      const pendingToken = new Promise((resolve) => {
        resolveToken = resolve;
      });
      fetchMock.mockImplementationOnce(() => pendingToken);

      const first = adapter.send(content, address);
      const second = adapter.send(content, address);
      // Both sends are now waiting on the same token promise.
      fetchMock.mockResolvedValue(sendResponse());
      resolveToken(tokenResponse());

      const results = await Promise.all([first, second]);

      expect(results.map((result) => result.success)).toEqual([true, true]);
      expect(tokenCalls(fetchMock)).toBe(1);
    });

    it('drops a cached token after FCM answers 401 so the next send re-authenticates', async () => {
      const { adapter, fetchMock } = setup();
      fetchMock.mockResolvedValueOnce(tokenResponse('stale'));
      fetchMock.mockResolvedValueOnce(
        sendResponse({ error: { status: 'UNAUTHENTICATED' } }, 401),
      );
      fetchMock.mockResolvedValueOnce(tokenResponse('fresh'));
      fetchMock.mockResolvedValueOnce(sendResponse());

      const first = await adapter.send(content, address);
      expect(first.error?.code).toBe('push_http_401');
      await adapter.send(content, address);

      expect(tokenCalls(fetchMock)).toBe(2);
    });
  });
});
