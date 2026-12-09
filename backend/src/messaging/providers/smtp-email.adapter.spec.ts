import { Logger } from '@nestjs/common';
import { createTransport as nodemailerCreateTransport } from 'nodemailer';
import { OtpStrategy } from '../strategies/otp.strategy';
import { SmtpConfig, SmtpEmailAdapter } from './smtp-email.adapter';

// The vendor is replaced wholesale: the adapter only ever calls
// `createTransport()` once and then `sendMail()` on whatever it gets back, so a
// plain object is a complete stand-in and no socket is ever opened.
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

const createTransport = nodemailerCreateTransport as unknown as jest.Mock;

const OTP = '123456';
// Compiled by the real strategy rather than hand-written, so the fixture cannot
// go stale if `OtpStrategy` changes its template.
const COMPILED = new OtpStrategy().compile({
  channel: 'email',
  kind: 'otp',
  address: { to: 'user@example.com' },
  payload: { code: OTP, ttlMin: 3 },
});
const SUBJECT = COMPILED.subject as string;
const TEXT = COMPILED.text as string;
const HTML = COMPILED.html as string;

// The two compiled shapes the adapter is exercised with.
const OTP_EMAIL = { subject: SUBJECT, text: TEXT, html: HTML };
const PLAIN_EMAIL = { subject: SUBJECT, text: TEXT };

const TO = 'user@example.com';
const HOST = 'mail.example.test';
const PORT = 587;
const USER = 'no-reply@avyd.ir';
const PASS = 'smtp-pass-not-a-real-secret';
const FROM = 'no-reply@avyd.ir';
const MESSAGE_ID = '<3f7c1a2b@mail.example.test>';
// The vendor's own error text, which quotes whatever the server said.
const VENDOR_FAILURE = 'connection refused';

// What the adapter is given when a test does not care where the config comes
// from. A test that *does* care passes its own partial config instead, verbatim,
// so the environment is free to supply the keys it leaves out.
const BASE_CONFIG: SmtpConfig = {
  host: HOST,
  port: PORT,
  secure: false,
  user: USER,
  pass: PASS,
  from: FROM,
};

// Every variable the adapter reads. Cleared before each test and restored after
// it, so the developer's own `backend/.env` can neither leak into a test nor make
// one pass by accident — and every test therefore runs with the SMTP host absent
// from the environment unless it puts one there itself.
const SMTP_ENV_KEYS = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'SMTP_FROM_NAME',
  'SMTP_HELO_NAME',
];

const ORIGINAL_ENV: Record<string, string | undefined> = {};
for (const key of SMTP_ENV_KEYS) {
  ORIGINAL_ENV[key] = process.env[key];
}

// A nodemailer failure carries a short machine code; its `message` is the
// vendor's own text and can quote the recipient.
function smtpError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

// Undoes everything `setup()` installed, even when an assertion throws mid-test.
let restore: () => void = () => undefined;

function setup(config: Partial<SmtpConfig> = BASE_CONFIG) {
  for (const key of SMTP_ENV_KEYS) delete process.env[key];

  const sendMail = jest.fn().mockResolvedValue({ messageId: MESSAGE_ID });
  const transporter = { sendMail };

  createTransport.mockReset();
  createTransport.mockReturnValue(transporter);

  const log = jest
    .spyOn(Logger.prototype, 'log')
    .mockImplementation(() => undefined);
  const warn = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  const error = jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);

  restore = () => {
    log.mockRestore();
    warn.mockRestore();
    error.mockRestore();
    createTransport.mockReset();
    for (const key of SMTP_ENV_KEYS) {
      const original = ORIGINAL_ENV[key];
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    }
  };

  const adapter = new SmtpEmailAdapter(config);

  return { adapter, sendMail, log, warn, error, createTransport };
}

// The message object handed to the vendor, and the transport options the adapter
// built it from. A bare `jest.fn()` is untyped, so both come back as `any[][]`
// and are cast once here instead of at every call site.
function messageOf(sendMail: jest.Mock): Record<string, unknown> {
  const calls = sendMail.mock.calls as unknown as unknown[][];
  return (calls[0]?.[0] ?? {}) as Record<string, unknown>;
}

function transportOptions(): Record<string, unknown> {
  const calls = createTransport.mock.calls as unknown as unknown[][];
  return (calls[0]?.[0] ?? {}) as Record<string, unknown>;
}

// What a log reader could see across every level the adapter uses.
function loggedText(...mocks: jest.SpyInstance[]): string {
  const lines: string[] = [];
  for (const mock of mocks) {
    const calls = mock.mock.calls as unknown as unknown[][];
    for (const args of calls) {
      lines.push(args.map((a) => String(a)).join(' '));
    }
  }
  return lines.join('\n');
}

afterEach(() => {
  restore();
});

describe('SmtpEmailAdapter', () => {
  describe('send', () => {
    it('hands the message to the vendor and reports the vendor message id', async () => {
      const { adapter } = setup();

      const result = await adapter.send(OTP_EMAIL, { to: TO });

      expect(result).toEqual({
        success: true,
        providerMessageId: MESSAGE_ID,
      });
    });

    it('is the adapter the email channel is registered under', () => {
      const { adapter } = setup();

      expect(adapter.name).toBe('email');
    });

    it('addresses the message from the configured sender', async () => {
      const { adapter, sendMail } = setup();

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(messageOf(sendMail).from).toBe(FROM);
    });

    it('renders the sender as "Name <address>" when a from name is set', async () => {
      const config = { ...BASE_CONFIG, fromName: 'آوید' };
      const { adapter, sendMail } = setup(config);

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(messageOf(sendMail).from).toBe(`آوید <${FROM}>`);
    });

    it('sends the compiled subject and html body to the recipient', async () => {
      const { adapter, sendMail } = setup();

      await adapter.send(OTP_EMAIL, { to: TO });

      const message = messageOf(sendMail);
      expect(message.to).toBe(TO);
      expect(message.subject).toBe(SUBJECT);
      expect(message.html).toBe(HTML);
      // The plaintext body is not sent alongside the html one.
      expect(message.text).toBeUndefined();
    });

    it('falls back to the plaintext body when the strategy produced no html', async () => {
      const { adapter, sendMail } = setup();

      await adapter.send(PLAIN_EMAIL, { to: TO });

      const message = messageOf(sendMail);
      expect(message.text).toBe(TEXT);
      expect(message.html).toBeUndefined();
    });

    it('still delivers a compiled message that carries no body at all', async () => {
      const { adapter, sendMail } = setup();

      const result = await adapter.send({}, { to: TO });

      expect(result.success).toBe(true);
      const message = messageOf(sendMail);
      expect(message.html).toBeUndefined();
      expect(message.text).toBeUndefined();
    });

    it('reports a failure instead of throwing when the vendor rejects it', async () => {
      const { adapter, sendMail } = setup();
      sendMail.mockRejectedValue(smtpError('EAUTH', '535 rejected'));

      // `await` on a rejecting promise is the assertion: a throw would fail the
      // test here instead of producing a result to inspect.
      const result = await adapter.send(OTP_EMAIL, { to: TO });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('smtp_send_failed');
      expect(result.providerMessageId).toBeUndefined();
    });

    it('reports a failure instead of throwing when the transport blows up', async () => {
      const { adapter, sendMail } = setup();
      sendMail.mockRejectedValue(new TypeError('fetch failed'));

      const result = await adapter.send(OTP_EMAIL, { to: TO });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('smtp_send_failed');
    });

    it('reports a failure when the vendor resolved but refused the recipient', async () => {
      const { adapter, sendMail } = setup();
      sendMail.mockResolvedValue({ messageId: MESSAGE_ID, rejected: [TO] });

      const result = await adapter.send(OTP_EMAIL, { to: TO });

      // A resolved promise is not a delivery: the envelope came back with the
      // recipient refused.
      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('smtp_send_failed');
    });

    it('keeps the recipient, the OTP and the password out of the error', async () => {
      const { adapter, sendMail } = setup();
      sendMail.mockRejectedValue(smtpError('EENVELOPE', `550 5.1.1 ${TO}`));

      const result = await adapter.send(OTP_EMAIL, { to: TO });

      const message = result.error?.message ?? '';
      expect(message).not.toContain(TO);
      expect(message).not.toContain(OTP);
      expect(message).not.toContain(PASS);
      // Still a short, human-readable English sentence for the caller.
      expect(message.length).toBeGreaterThan(0);
      expect(message.length).toBeLessThanOrEqual(80);
    });

    it('reports `smtp_unavailable` and contacts nobody without a host', async () => {
      const { createTransport, sendMail, warn } = setup();
      const unconfigured = new SmtpEmailAdapter();

      const result = await unconfigured.send(OTP_EMAIL, { to: TO });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('smtp_unavailable');
      // A deployment with no SMTP host is a misconfiguration, so it is loud.
      expect(warn).toHaveBeenCalled();
      expect(createTransport).not.toHaveBeenCalled();
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('reads the environment when it sends, not when it is constructed', async () => {
      const { createTransport, sendMail } = setup();
      const adapter = new SmtpEmailAdapter();
      process.env.SMTP_HOST = HOST;
      process.env.SMTP_FROM = FROM;

      const result = await adapter.send(OTP_EMAIL, { to: TO });

      // The adapter existed before the variables did, so only a read inside
      // `send()` can see them.
      expect(result.success).toBe(true);
      expect(createTransport).toHaveBeenCalledTimes(1);
      expect(transportOptions().host).toBe(HOST);
      expect(messageOf(sendMail).from).toBe(FROM);
    });

    it('ignores an environment cleared after the adapter was constructed', async () => {
      const { createTransport, sendMail } = setup();
      process.env.SMTP_HOST = HOST;
      process.env.SMTP_FROM = FROM;
      const adapter = new SmtpEmailAdapter();
      delete process.env.SMTP_HOST;

      const result = await adapter.send(OTP_EMAIL, { to: TO });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('smtp_unavailable');
      expect(createTransport).not.toHaveBeenCalled();
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('lets the constructor config win over the environment', async () => {
      const { adapter, sendMail } = setup();
      process.env.SMTP_FROM = 'wrong@avyd.ir';

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(messageOf(sendMail).from).toBe(FROM);
    });

    it('never writes the OTP, the subject, the body or the password to the log', async () => {
      const { adapter, log, warn, error } = setup();

      await adapter.send(OTP_EMAIL, { to: TO });

      // Guards the negative assertions below: an adapter that logs nothing at all
      // would pass "no OTP in the log" while being undiagnosable.
      const logged = loggedText(log, warn, error);
      expect(logged).not.toBe('');

      expect(logged).not.toContain(OTP);
      expect(logged).not.toContain(SUBJECT);
      expect(logged).not.toContain('<!doctype html>');
      expect(logged).not.toContain(TEXT);
      expect(logged).not.toContain(TO);
      expect(logged).not.toContain(PASS);
    });

    it('masks the recipient in the log', async () => {
      const { adapter, log, warn, error } = setup();

      await adapter.send(OTP_EMAIL, { to: TO });

      // One character of the local part survives, the domain survives whole.
      expect(loggedText(log, warn, error)).toMatch(/u\*+@example\.com/);
    });

    it('masks the recipient on the failure path too', async () => {
      const { adapter, log, warn, error, sendMail } = setup();
      sendMail.mockRejectedValue(smtpError('ECONNECTION', VENDOR_FAILURE));

      await adapter.send(OTP_EMAIL, { to: TO });

      const logged = loggedText(log, warn, error);
      expect(logged).toMatch(/u\*+@example\.com/);
      expect(logged).not.toContain(TO);
      // The vendor's machine code is what makes the line diagnosable; its own
      // text can quote the recipient, so that never reaches the log.
      expect(logged).not.toContain(VENDOR_FAILURE);
      expect(logged).toContain('ECONNECTION');
    });
  });

  describe('transporter', () => {
    it('is not built until the first send, and is reused after that', async () => {
      const { adapter, createTransport, sendMail } = setup();

      expect(createTransport).not.toHaveBeenCalled();

      await adapter.send(PLAIN_EMAIL, { to: TO });
      await adapter.send(PLAIN_EMAIL, { to: TO });

      // One handshake (connect, EHLO, STARTTLS, AUTH) for two messages.
      expect(createTransport).toHaveBeenCalledTimes(1);
      expect(sendMail).toHaveBeenCalledTimes(2);
    });

    it('connects to the configured host and port', async () => {
      const { adapter, createTransport } = setup();

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(createTransport).toHaveBeenCalledTimes(1);
      const options = transportOptions();
      expect(options.host).toBe(HOST);
      expect(options.port).toBe(PORT);
    });

    it('authenticates with the configured credentials', async () => {
      const { adapter } = setup();

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().auth).toEqual({ user: USER, pass: PASS });
    });

    it('sends no credentials at all when none are configured', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });

      await adapter.send(PLAIN_EMAIL, { to: TO });

      // An empty `auth` object would make nodemailer try to log in and fail.
      expect(transportOptions()).not.toHaveProperty('auth');
    });

    it('never claims a domain it is not authorised to speak for', async () => {
      const { adapter } = setup();

      await adapter.send(PLAIN_EMAIL, { to: TO });

      // `mail.avyd.ir` answers `EHLO avyd.ir` with
      // "550 Bad HELO - Host impersonating domain name", and nodemailer defaults
      // `name` to `os.hostname()`, which is a container id and never a domain. So
      // the key must stay absent unless an operator sets one deliberately.
      expect(transportOptions()).not.toHaveProperty('name');
    });

    it('sends the EHLO name only when one is configured', async () => {
      const config = { ...BASE_CONFIG, heloName: 'tester' };
      const { adapter } = setup(config);

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().name).toBe('tester');
    });

    it('takes the EHLO name from SMTP_HELO_NAME when it is set', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });
      process.env.SMTP_HELO_NAME = 'tester';

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().name).toBe('tester');
    });

    it('keeps TLS certificate verification on', async () => {
      const { adapter } = setup();

      await adapter.send(PLAIN_EMAIL, { to: TO });

      // The production STARTTLS certificate chains to a public CA, so there is
      // no reason to weaken the check.
      expect(transportOptions()).not.toHaveProperty('tls');
    });
  });

  describe('SMTP_SECURE', () => {
    it('uses implicit TLS when it is the string "true"', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });
      process.env.SMTP_SECURE = 'true';

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().secure).toBe(true);
    });

    it('starts in the clear when it is unset, so STARTTLS can upgrade it', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().secure).toBe(false);
    });

    it('starts in the clear for any value other than the exact "true"', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });
      process.env.SMTP_SECURE = 'yes';

      await adapter.send(PLAIN_EMAIL, { to: TO });

      // A typo must not silently mean "implicit TLS", which breaks port 587.
      expect(transportOptions().secure).toBe(false);
    });
  });

  describe('SMTP_PORT', () => {
    it('defaults to the submission port when it is unset', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().port).toBe(587);
    });

    it('defaults to the submission port when it is not a number', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });
      process.env.SMTP_PORT = 'not-a-port';

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().port).toBe(587);
    });

    it('uses the configured port when it is set', async () => {
      const { adapter } = setup({ host: HOST, from: FROM });
      process.env.SMTP_PORT = '465';

      await adapter.send(PLAIN_EMAIL, { to: TO });

      expect(transportOptions().port).toBe(465);
    });
  });
});
