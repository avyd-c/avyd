import { Logger } from '@nestjs/common';
import { MyMemoryTranslationProvider } from './mymemory-translation.provider';

const ENDPOINT = 'https://api.mymemory.translated.net/get';
const SOURCE = 'برگر چیزبرگر';

// Everything the provider installs, undone after every test — including one
// that throws mid-assertion.
let restore: () => void = () => undefined;

function setup() {
  // `mockReset` leaves a real network call impossible: the spy's implementation
  // is gone, so a test that forgets to answer cannot reach the internet.
  const fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockReset() as unknown as jest.Mock;

  // A real signal, so the provider always gets one, and no timer is armed for
  // an upstream call that never happens.
  const timeout = jest
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(new AbortController().signal);
  const warn = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);

  restore = () => {
    // `mockRestore` puts the real `fetch` back on `globalThis`.
    fetchMock.mockRestore();
    timeout.mockRestore();
    warn.mockRestore();
  };

  return {
    provider: new MyMemoryTranslationProvider(),
    fetch: fetchMock,
    timeout,
    warn,
  };
}

afterEach(() => {
  restore();
});

/** What `fetch` resolves to for a MyMemory answer. */
function upstream(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response;
}

/** What `fetch` resolves to when the body is not the answer we asked for. */
function unparseable(): Response {
  return {
    ok: true,
    status: 200,
    json: jest.fn().mockRejectedValue(new SyntaxError('bad json')),
  } as unknown as Response;
}

/** The answer shape for a successful translation. */
function translated(text: string) {
  return {
    responseData: { translatedText: text },
    responseStatus: 200,
    responseDetails: '',
  };
}

/** What the provider asked the vendor for, read back through a real URL. */
function requested(fetchMock: jest.Mock, call = 0): URL {
  const [url] = fetchMock.mock.calls[call] as [string, unknown];
  return new URL(url);
}

/** The rejection reason of a failed call, asserting the raw i18n key. */
async function rawKey(promise: Promise<unknown>): Promise<unknown> {
  const err = await promise.then(
    () => {
      throw new Error('expected the call to reject');
    },
    (e: { getResponse: () => unknown }) => e,
  );
  // Nest 11 wraps a string response as { message, statusCode, error }.
  const response = err.getResponse() as { message?: unknown } | string;
  return typeof response === 'string' ? response : response.message;
}

describe('MyMemoryTranslationProvider', () => {
  describe('translate', () => {
    it('returns the text the vendor translated', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream(translated('Burger')));

      const result = await provider.translate(SOURCE, 'fa', 'en');

      expect(result).toBe('Burger');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('asks MyMemory for the text and the source-to-target pair', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream(translated('Burger')));

      await provider.translate(SOURCE, 'fa', 'en');

      const url = requested(fetchMock);
      expect(`${url.origin}${url.pathname}`).toBe(ENDPOINT);
      // Read back through a parser: the text is Persian and the pair holds a
      // `|`, so neither survives a hand-rolled query string unencoded.
      expect(url.searchParams.get('q')).toBe(SOURCE);
      expect(url.searchParams.get('langpair')).toBe('fa|en');
    });

    it('gives the upstream call five seconds before giving up on it', async () => {
      const { provider, fetch: fetchMock, timeout } = setup();
      fetchMock.mockResolvedValue(upstream(translated('Burger')));

      await provider.translate(SOURCE, 'fa', 'en');

      expect(timeout).toHaveBeenCalledWith(5000);
    });

    it('trims the translation the vendor sends back', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream(translated('  Burger\n')));

      expect(await provider.translate(SOURCE, 'fa', 'en')).toBe('Burger');
    });

    it('reports an upstream 429 as a spent quota, not a broken service', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream({}, 429));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_rate_limited',
      );
    });

    it('reads the quota the vendor reports inside a 200 answer', async () => {
      const { provider, fetch: fetchMock } = setup();
      // HTTP 200, an empty translation, and the reason in the body only. The
      // details carry no marker, so `responseStatus` alone decides this.
      const spent = {
        responseStatus: 429,
        responseDetails: 'MYMEMORY WARNING: QUOTA EXCEEDED',
        responseData: { translatedText: '' },
      };
      fetchMock.mockResolvedValue(upstream(spent));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_rate_limited',
      );
    });

    it('reads the quota the vendor flags as a field', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(
        upstream({ quotaFinished: true, responseData: {} }),
      );

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_rate_limited',
      );
    });

    it('reads the quota the vendor only names in its details', async () => {
      const { provider, fetch: fetchMock } = setup();
      const spent = {
        responseStatus: 200,
        responseDetails: 'quotaFinished: the free quota is spent',
        responseData: { translatedText: '' },
      };
      fetchMock.mockResolvedValue(upstream(spent));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_rate_limited',
      );
    });

    it('reports any other upstream status as unavailable', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream('<html>oops</html>', 502));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_unavailable',
      );
    });

    it('reports a network failure or a timeout as unavailable', async () => {
      const { provider, fetch: fetchMock } = setup();
      const timeoutError = Object.assign(new Error('timed out'), {
        name: 'TimeoutError',
      });
      fetchMock.mockRejectedValue(timeoutError);

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_unavailable',
      );
    });

    it('reports a body that is not the answer we asked for as unavailable', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(unparseable());

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_unavailable',
      );
    });

    it('reports an answer with no translation in it as unavailable', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream({ responseStatus: 200 }));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_unavailable',
      );
    });

    it('reports a blank translation as unavailable', async () => {
      const { provider, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(upstream(translated('   ')));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_unavailable',
      );
    });

    it('refuses the source echoed back as a translation', async () => {
      const { provider, fetch: fetchMock } = setup();
      // The vendor has no entry for a proper noun or a number and answers with
      // the input. Writing that into the English field would be a silent lie,
      // so it is refused like any other unusable answer.
      fetchMock.mockResolvedValue(upstream(translated(SOURCE)));

      expect(await rawKey(provider.translate(SOURCE, 'fa', 'en'))).toBe(
        'menu.translate_unavailable',
      );
    });

    it('never writes the translated text into the log', async () => {
      const { provider, fetch: fetchMock, warn } = setup();
      fetchMock.mockResolvedValue(upstream({}, 429));

      const failure = provider.translate(SOURCE, 'fa', 'en');

      expect(await rawKey(failure)).toBe('menu.translate_rate_limited');
      const calls = warn.mock.calls as unknown as unknown[][];
      const logged = calls.map((args) => args.map(String).join(' ')).join('\n');
      expect(warn).toHaveBeenCalled();
      // Logs ship and are readable by anyone with host access; menu content
      // must not ride along in them.
      expect(logged).not.toContain(SOURCE);
    });
  });
});
