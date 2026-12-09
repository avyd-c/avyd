import { Logger } from '@nestjs/common';
import {
  MelipayamakConfig,
  MelipayamakSmsAdapter,
} from './melipayamak-sms.adapter';
import { OtpStrategy } from '../strategies/otp.strategy';

const OTP = '123456';
const PHONE = '+989123456789';
const FROM = '30004346';
// Compiled by the real strategy rather than hand-written, so the fixture cannot
// go stale if `OtpStrategy` changes its template.
const COMPILED_OTP = new OtpStrategy().compile({
  channel: 'sms',
  kind: 'otp',
  address: { to: PHONE },
  payload: { code: OTP, ttlMin: 3 },
});
const OTP_TEXT = COMPILED_OTP.text as string;
const OTP_ENDPOINT = 'https://rest.payamak-panel.com/api/SendSMS/SendOtp';
const SMS_ENDPOINT = 'https://rest.payamak-panel.com/api/SendSMS/SendSMS';
const PATTERN_ENDPOINT =
  'https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber';
// The approved pattern (متن پیش‌فرض) `bodyId`, and the text it renders:
// `کد تایید شما {0} می‌باشد.`
const PATTERN_ID = '557891';

const CONFIG: MelipayamakConfig = {
  username: 'user-1',
  password: 'pa55word',
  sender: FROM,
};

// Every variable the adapter reads. Cleared before each test and restored after
// it, so a developer's own `backend/.env` — or the CI image ENV — can neither
// leak into a test nor make one pass by accident, and the defaults below are
// the ones a deployment actually gets.
const MELIPAYAMAK_ENV_KEYS = [
  'MELIPAYAMAK_USERNAME',
  'MELIPAYAMAK_PASSWORD',
  'MELIPAYAMAK_SENDER',
  'MELIPAYAMAK_BASE_URL',
  'MELIPAYAMAK_PATTERN_ID',
  'MELIPAYAMAK_TIMEOUT_MS',
];

const ORIGINAL_ENV = new Map<string, string | undefined>(
  MELIPAYAMAK_ENV_KEYS.map((key) => [key, process.env[key]]),
);

// Every mock the tests install, so `afterEach` can undo them even when an
// assertion throws mid-test.
let restore: () => void = () => undefined;

function setup(config: Partial<MelipayamakConfig> = CONFIG) {
  for (const key of MELIPAYAMAK_ENV_KEYS) delete process.env[key];

  const fetchMock = jest.fn() as unknown as typeof fetch;
  const previous = globalThis.fetch;
  globalThis.fetch = fetchMock;

  const log = jest
    .spyOn(Logger.prototype, 'log')
    .mockImplementation(() => undefined);
  const error = jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
  const warn = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  // A real signal, so the adapter always gets one, and no timer is armed for a
  // vendor call that never happens.
  const timeout = jest
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(new AbortController().signal);

  restore = () => {
    globalThis.fetch = previous;
    log.mockRestore();
    error.mockRestore();
    warn.mockRestore();
    timeout.mockRestore();
    for (const key of MELIPAYAMAK_ENV_KEYS) {
      const original = ORIGINAL_ENV.get(key);
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    }
  };

  return {
    adapter: new MelipayamakSmsAdapter(config),
    fetch: fetchMock as unknown as jest.Mock,
    timeout,
    log,
    error,
    warn,
  };
}

// Mocks what `fetch` resolves to. `body` is the vendor's plain integer-string
// `ReturnValue`, not a JSON or an XML envelope.
function vendorReply(body: string, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: jest.fn().mockResolvedValue(body),
  };
}

// The REST envelope `rest.payamak-panel.com` really answers with, where
// `Value` is the `ReturnValue` and `RetStatus` says whether the web service
// looked at the request at all. Verified against the live vendor.
function vendorEnvelope(value: string | number, retStatus = 1) {
  return vendorReply(
    JSON.stringify({
      Value: value,
      RetStatus: retStatus,
      StrRetStatus: retStatus === 1 ? 'Ok' : 'InvalidData',
    }),
  );
}

// What the adapter actually posted to the vendor: `[url, init]`, with the body
// read back through a real form parser.
function posted(
  fetchMock: jest.Mock,
  call = 0,
): { url: string; init: RequestInit; fields: URLSearchParams } {
  const [url, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  return {
    url,
    init,
    fields: new URLSearchParams(init.body as string),
  };
}

// `Logger` takes varargs, so one call can carry the payload as a second
// argument.
function loggedText(mock: jest.SpyInstance): string {
  const calls = mock.mock.calls as unknown as unknown[][];
  return calls.map((args) => args.map((a) => String(a)).join(' ')).join('\n');
}

afterEach(() => {
  restore();
});

describe('MelipayamakSmsAdapter', () => {
  describe('send', () => {
    it('reports the recId of an accepted message as the provider message id', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('481520'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ success: true, providerMessageId: '481520' });
    });

    it('maps a documented ReturnValue onto a melipayamak error code', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('3'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_3');
      expect(result.error?.message).toBe('daily send limit reached');
      expect(result.providerMessageId).toBeUndefined();
    });

    it('reports an undocumented ReturnValue rather than calling it a success', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('999'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_999');
      expect(result.providerMessageId).toBeUndefined();
    });

    it('keeps the minus sign of a negative ReturnValue in the error code', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('-109'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_-109');
    });

    // `rest.payamak-panel.com` does not answer with a bare integer: it answers
    // with the envelope below, where `Value` is the `ReturnValue`. Reading only
    // the integer form reported a send the vendor had accepted as "an
    // unexpected response".
    it('reads the recId out of the REST envelope', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorEnvelope('481520'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result).toEqual({ success: true, providerMessageId: '481520' });
    });

    it('maps a rejected ReturnValue carried by the envelope', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorEnvelope('2'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_2');
      expect(result.error?.message).toBe('insufficient credit');
    });

    it('reports an unrecognised credential as the documented code', async () => {
      const { adapter, fetch: fetchMock } = setup();
      // What the vendor really answers for an APIKey it does not recognise:
      // `Value` is 0 and the web service refused the request as invalid data.
      fetchMock.mockResolvedValue(vendorEnvelope('0', 35));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_0');
      expect(result.error?.message).toBe('wrong username or password');
    });

    it('fails on an envelope that carries no Value at all', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('{"Message":"no such route"}'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.error?.code).toBe('melipayamak_unexpected_response');
    });

    it('logs the vendor RetStatus of an envelope so a refused send is debuggable', async () => {
      const { adapter, fetch: fetchMock, error } = setup();
      fetchMock.mockResolvedValue(vendorEnvelope('0', 35));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(loggedText(error)).toContain('ret_35:InvalidData');
    });

    it('logs a bare-integer reply with no RetStatus, rather than a placeholder', async () => {
      const { adapter, fetch: fetchMock, error } = setup();
      fetchMock.mockResolvedValue(vendorReply('3'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      // Only the REST envelope carries a RetStatus. A reply without one must
      // not log `ret_undefined`, or the log reads as a vendor failure.
      expect(loggedText(error)).toContain('reason=-');
    });

    it('fails the send instead of throwing when the network call throws', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockRejectedValue(new Error('ECONNRESET'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      // `MessagingService.send()` awaits the adapter with no try/catch, so a
      // throw here would turn a routine OTP request into a 500.
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_network_error');
      expect(result.providerMessageId).toBeUndefined();
    });

    it('fails the send instead of throwing when the vendor never answers', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockRejectedValue(new Error('The operation was aborted'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_network_error');
      // A hung vendor call must not pin the caller open indefinitely.
      expect(posted(fetchMock).init.signal).toBeInstanceOf(AbortSignal);
    });

    it('fails the send when the vendor replies with an HTTP error page', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('<html>gateway</html>', 502));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_http_502');
    });

    it('fails the send when the body is not a ReturnValue at all', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('OK'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_unexpected_response');
    });

    it('sends an OTP through SendOtp, where the code is the whole payload', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('481520'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      const { url, fields } = posted(fetchMock);
      expect(url).toBe(OTP_ENDPOINT);
      expect(fields.get('code')).toBe(OTP);
      expect(fields.get('to')).toBe(PHONE);
      expect(fields.get('from')).toBe(FROM);
      expect(fields.get('username')).toBe('user-1');
      expect(fields.get('password')).toBe('pa55word');
      // `text` belongs to SendSMS only, and SendOtp rejects an unknown field.
      expect(fields.has('text')).toBe(false);
    });

    it('sends a message that carries no code through SendSMS', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('481521'));

      await adapter.send({ text: OTP_TEXT }, { to: PHONE });

      const { url, fields } = posted(fetchMock);
      expect(url).toBe(SMS_ENDPOINT);
      expect(fields.get('text')).toBe(OTP_TEXT);
      expect(fields.has('code')).toBe(false);
    });

    it('sends through SendSMS when the code is not a bare number', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('481522'));

      // Not OTP-shaped, so trusting it would put prose into the vendor's
      // `code` field.
      const compiled = {
        text: OTP_TEXT,
        data: { code: 'your order 12 is ready' },
      };

      await adapter.send(compiled, { to: PHONE });

      const { url, fields } = posted(fetchMock);
      expect(url).toBe(SMS_ENDPOINT);
      expect(fields.get('text')).toBe(OTP_TEXT);
      expect(fields.has('code')).toBe(false);
    });

    it('posts the message as a UTF-8 form body so Persian text survives', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('481523'));

      await adapter.send({ text: OTP_TEXT }, { to: PHONE });

      const { init, fields } = posted(fetchMock);
      const headers = init.headers as Record<string, string>;
      expect(init.method).toBe('POST');
      expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
      expect(typeof init.body).toBe('string');
      // Round-trips through a real form parser, so this can only hold if the
      // body was percent-encoded as UTF-8 rather than left as raw Persian.
      expect(fields.get('text')).toBe(OTP_TEXT);
      expect(init.body as string).not.toContain('کد تایید شما');
      expect(init.body as string).not.toContain(' ');
    });

    it('never writes the OTP or the message body to the log', async () => {
      const { adapter, fetch: fetchMock, log, error } = setup();
      fetchMock.mockResolvedValue(vendorReply('3'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      // Guards the negative assertions below: an adapter that logs nothing at
      // all would pass "no OTP in the log" and be no more debuggable. A
      // rejected send is logged at `error`, not `log`.
      expect(error).toHaveBeenCalled();

      const logged = `${loggedText(log)}\n${loggedText(error)}`;
      expect(logged).not.toContain(OTP);
      expect(logged).not.toContain('کد تایید شما');
      // …but the send is still observable, so a rejected message is
      // debuggable.
      expect(logged).toContain('melipayamak_3');
      expect(logged).toContain(String(OTP_TEXT.length));
    });

    it('masks every digit of the phone number except the last four', async () => {
      const { adapter, fetch: fetchMock, log } = setup();
      fetchMock.mockResolvedValue(vendorReply('481524'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      const logged = loggedText(log);
      expect(logged).toContain('6789');
      expect(logged).not.toContain('+98912345');
      expect(logged).not.toContain('989123456789');
    });

    it('uses the configured base url verbatim, so a sandbox can be used', async () => {
      const { adapter, fetch: fetchMock } = setup({
        ...CONFIG,
        baseUrl: 'https://sandbox.payamak-panel.com/api/SendSMS',
      });
      fetchMock.mockResolvedValue(vendorReply('481525'));

      await adapter.send({ text: OTP_TEXT }, { to: PHONE });

      // The documented base ends with the plain endpoint's *name* but is a
      // prefix, not the endpoint: the vendor's routes are `/SendOtp` and
      // `/SendSMS` under it, and `POST .../api/SendSMS` is itself a 404. So the
      // segment is appended even when the base already ends with it.
      expect(posted(fetchMock).url).toBe(
        'https://sandbox.payamak-panel.com/api/SendSMS/SendSMS',
      );
    });

    // The value this deployment is configured with, and the direct cause of the
    // OTP sends failing as `melipayamak_http_404`: appending the endpoint to a
    // base that already ends with it produced `/SendOtp/SendOtp`, which the
    // vendor answers with a 404 HTML page instead of a `ReturnValue`.
    it('does not double the endpoint when the base already names SendOtp', async () => {
      const { adapter, fetch: fetchMock } = setup({
        ...CONFIG,
        baseUrl: 'https://rest.payamak-panel.com/api/SendSMS/SendOtp',
      });
      fetchMock.mockResolvedValue(vendorEnvelope('481520'));

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(posted(fetchMock).url).toBe(
        'https://rest.payamak-panel.com/api/SendSMS/SendOtp',
      );
      expect(result.success).toBe(true);
      expect(result.providerMessageId).toBe('481520');
    });

    it('swaps a SendOtp base for its SendSMS sibling on a plain send', async () => {
      const { adapter, fetch: fetchMock } = setup({
        ...CONFIG,
        baseUrl: 'https://rest.payamak-panel.com/api/SendSMS/SendOtp',
      });
      fetchMock.mockResolvedValue(vendorEnvelope('481521'));

      await adapter.send({ text: OTP_TEXT }, { to: PHONE });

      // A doubled `/SendOtp/SendSMS` would 404 just as `/SendOtp/SendOtp` did.
      expect(posted(fetchMock).url).toBe(
        'https://rest.payamak-panel.com/api/SendSMS/SendSMS',
      );
    });

    // An approved shared service line accepts nothing but an approved pattern,
    // so a configured pattern is the route that makes an OTP reachable.
    describe('with a configured pattern', () => {
      const PATTERN_CONFIG: MelipayamakConfig = {
        ...CONFIG,
        patternId: PATTERN_ID,
      };

      it('sends the code through the pattern route as its only argument', async () => {
        const { adapter, fetch: fetchMock } = setup(PATTERN_CONFIG);
        fetchMock.mockResolvedValue(vendorEnvelope('481520'));

        const result = await adapter.send(COMPILED_OTP, { to: PHONE });

        const { url, fields } = posted(fetchMock);
        expect(url).toBe(PATTERN_ENDPOINT);
        expect(fields.get('bodyId')).toBe(PATTERN_ID);
        // `text` is the ordered argument list of the pattern, not the message:
        // the pattern renders `کد تایید شما {0} می‌باشد.` itself.
        expect(fields.get('text')).toBe(OTP);
        expect(fields.get('code')).toBeNull();
        // The pattern is bound to its shared line, so `from` is not sent.
        expect(fields.get('from')).toBeNull();
        expect(result).toEqual({ success: true, providerMessageId: '481520' });
      });

      it('reports the pattern id in the log, so an unapproved one is visible', async () => {
        const { adapter, fetch: fetchMock, error } = setup(PATTERN_CONFIG);
        // What the vendor answers for a `bodyId` it has not approved.
        fetchMock.mockResolvedValue(vendorEnvelope('-4'));

        const result = await adapter.send(COMPILED_OTP, { to: PHONE });

        expect(result.error?.code).toBe('melipayamak_-4');
        expect(result.error?.message).toBe(
          'the pattern body id is not valid or is not approved',
        );
        const logged = loggedText(error);
        expect(logged).toContain(`pattern=${PATTERN_ID}`);
        expect(logged).not.toContain(OTP);
      });

      it('keeps a message that carries no code on the plain route', async () => {
        const { adapter, fetch: fetchMock } = setup(PATTERN_CONFIG);
        fetchMock.mockResolvedValue(vendorEnvelope('481521'));

        await adapter.send({ text: OTP_TEXT }, { to: PHONE });

        // A pattern needs its arguments filled: posting the prose as one would
        // answer "the sent variables do not match the pattern".
        const { url, fields } = posted(fetchMock);
        expect(url).toBe(SMS_ENDPOINT);
        expect(fields.get('text')).toBe(OTP_TEXT);
        expect(fields.get('bodyId')).toBeNull();
      });

      it('does not apply a pattern to a code that is not a bare number', async () => {
        const { adapter, fetch: fetchMock } = setup(PATTERN_CONFIG);
        fetchMock.mockResolvedValue(vendorEnvelope('481522'));

        await adapter.send(
          { text: OTP_TEXT, data: { code: 'your order 12 is ready' } },
          { to: PHONE },
        );

        const { url, fields } = posted(fetchMock);
        expect(url).toBe(SMS_ENDPOINT);
        expect(fields.get('bodyId')).toBeNull();
      });

      it('works when the configured base already names the OTP route', async () => {
        const { adapter, fetch: fetchMock } = setup({
          ...PATTERN_CONFIG,
          baseUrl: 'https://rest.payamak-panel.com/api/SendSMS/SendOtp',
        });
        fetchMock.mockResolvedValue(vendorEnvelope('481520'));

        await adapter.send(COMPILED_OTP, { to: PHONE });

        // Not `/SendOtp/BaseServiceNumber`, which is a 404 for the same reason
        // `/SendOtp/SendOtp` was.
        expect(posted(fetchMock).url).toBe(PATTERN_ENDPOINT);
      });

      it('reads the pattern id out of the environment', async () => {
        const { adapter, fetch: fetchMock } = setup({});
        fetchMock.mockResolvedValue(vendorEnvelope('481520'));
        process.env.MELIPAYAMAK_USERNAME = 'env-user';
        process.env.MELIPAYAMAK_PASSWORD = 'env-pass';
        process.env.MELIPAYAMAK_SENDER = 'env-sender';
        process.env.MELIPAYAMAK_PATTERN_ID = PATTERN_ID;

        await adapter.send(COMPILED_OTP, { to: PHONE });

        const { url, fields } = posted(fetchMock);
        expect(url).toBe(PATTERN_ENDPOINT);
        expect(fields.get('bodyId')).toBe(PATTERN_ID);
      });
    });

    it('tolerates a trailing slash on the base url', async () => {
      const { adapter, fetch: fetchMock } = setup({
        ...CONFIG,
        baseUrl: 'https://rest.payamak-panel.com/api/SendSMS/',
      });
      fetchMock.mockResolvedValue(vendorEnvelope('481520'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(posted(fetchMock).url).toBe(
        'https://rest.payamak-panel.com/api/SendSMS/SendOtp',
      );
    });
  });

  // The adapters are constructed while `app.module.ts` is being required, which
  // is before `dotenv.config()` runs, so a construction-time read could never
  // see `backend/.env`. These set the variables *after* the adapter exists.
  describe('configuration', () => {
    it('reads the credentials and the base url from the environment', async () => {
      const { adapter, fetch: fetchMock } = setup({});
      fetchMock.mockResolvedValue(vendorReply('481520'));
      process.env.MELIPAYAMAK_USERNAME = 'env-user';
      process.env.MELIPAYAMAK_PASSWORD = 'env-pass';
      process.env.MELIPAYAMAK_SENDER = 'env-sender';
      process.env.MELIPAYAMAK_BASE_URL = 'https://env.example.test/api/SendSMS';

      await adapter.send(COMPILED_OTP, { to: PHONE });

      const { url, fields } = posted(fetchMock);
      expect(url).toBe('https://env.example.test/api/SendSMS/SendOtp');
      expect(fields.get('username')).toBe('env-user');
      expect(fields.get('password')).toBe('env-pass');
      expect(fields.get('from')).toBe('env-sender');
    });

    it('falls back to the documented base url when nothing is set', async () => {
      const { adapter, fetch: fetchMock } = setup();
      fetchMock.mockResolvedValue(vendorReply('481520'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(posted(fetchMock).url).toBe(OTP_ENDPOINT);
    });

    it('bounds the vendor call with the default timeout', async () => {
      const { adapter, fetch: fetchMock, timeout } = setup();
      fetchMock.mockResolvedValue(vendorReply('481520'));

      await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(timeout).toHaveBeenCalledWith(10000);
    });

    it('reads the timeout out of the environment as a number', async () => {
      // `setup()` (not `setup({})`): the credentials must be present or the
      // adapter refuses before it ever builds a timeout, and the env var has to
      // be set after `setup()` because that helper clears these keys.
      const { adapter, fetch: fetchMock, timeout } = setup();
      fetchMock.mockResolvedValue(vendorReply('481520'));
      process.env.MELIPAYAMAK_TIMEOUT_MS = '2500';

      await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(timeout).toHaveBeenCalledWith(2500);
    });

    it('refuses to send when the sender line is not configured', async () => {
      const { adapter, fetch: fetchMock } = setup({
        username: 'user-1',
        password: 'pa55word',
        sender: undefined,
      });

      const result = await adapter.send(COMPILED_OTP, { to: PHONE });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('melipayamak_not_configured');
      // An empty `from` comes back from the vendor as "invalid sender number",
      // which is far harder to diagnose than naming the env var here.
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
