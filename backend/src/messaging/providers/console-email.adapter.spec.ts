import { Logger } from '@nestjs/common';
import { ConsoleEmailAdapter } from './console-email.adapter';
import { OtpStrategy } from '../strategies/otp.strategy';

const OTP = '123456';
// Compiled by the real strategy rather than hand-written, so the fixture cannot
// go stale if `OtpStrategy` changes its template.
const COMPILED = new OtpStrategy().compile({
  channel: 'email',
  kind: 'otp',
  address: { to: 'user@example.com' },
  payload: { code: OTP, ttlMin: 3 },
});
const EMAIL_SUBJECT = COMPILED.subject as string;
const EMAIL_TEXT = COMPILED.text as string;
const EMAIL_HTML = COMPILED.html as string;

// Every mock the tests install, so `afterEach` can undo them even when an
// assertion throws mid-test.
let restore: () => void = () => undefined;

function setup(nodeEnv: string | undefined) {
  const previous = process.env.NODE_ENV;
  if (nodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = nodeEnv;
  }

  const log = jest
    .spyOn(Logger.prototype, 'log')
    .mockImplementation(() => undefined);
  const warn = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);

  restore = () => {
    log.mockRestore();
    warn.mockRestore();
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  };

  return { adapter: new ConsoleEmailAdapter(), log, warn };
}

// What a log reader could see, flattened. `Logger` takes varargs, so one call can
// carry the payload as a second argument.
function loggedText(mock: jest.SpyInstance): string {
  const calls = mock.mock.calls as unknown as unknown[][];
  return calls.map((args) => args.map((a) => String(a)).join(' ')).join('\n');
}

afterEach(() => {
  restore();
});

describe('ConsoleEmailAdapter', () => {
  describe('send', () => {
    it('never writes the OTP or the message body to the log', async () => {
      const { adapter, log } = setup('production');

      const result = await adapter.send(
        { subject: EMAIL_SUBJECT, text: EMAIL_TEXT, html: EMAIL_HTML },
        { to: 'user@example.com' },
      );

      // Guards the negative assertions below: an adapter that logs nothing at
      // all would pass "no OTP in the log" while leaking nothing useful either.
      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      expect(logged).not.toContain(OTP);
      expect(logged).not.toContain(EMAIL_TEXT);
      // …but the send is still observable, so a missing message is debuggable.
      expect(logged).toContain(String(EMAIL_TEXT.length));

      expect(result.success).toBe(true);
      expect(result.providerMessageId).toMatch(/^email_/);
    });

    it('does not leak the subject or the html body a compiled message carries', async () => {
      const { adapter, log } = setup('production');

      await adapter.send(
        { subject: EMAIL_SUBJECT, text: EMAIL_TEXT, html: EMAIL_HTML },
        { to: 'user@example.com' },
      );

      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      expect(logged).not.toContain('<!doctype html>');
      expect(logged).not.toContain(EMAIL_SUBJECT);
    });

    it('masks the recipient down to one local character and the whole domain', async () => {
      const { adapter, log } = setup('production');

      await adapter.send(
        { subject: EMAIL_SUBJECT, text: EMAIL_TEXT, html: EMAIL_HTML },
        { to: 'user@example.com' },
      );

      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      // One character of the local part survives; the domain survives whole.
      expect(logged).toMatch(/u\*+@example\.com/);
      expect(logged).toContain('@example.com');
      // An address is personal data, so neither the local part nor the whole
      // address may appear.
      expect(logged).not.toContain('user');
      expect(logged).not.toContain('user@example.com');
    });

    it('masks a recipient that is not shaped like an address so it cannot survive unmasked', async () => {
      const { adapter, log } = setup('production');

      // No `@` to split on, so the value falls back to phone masking instead of
      // being logged verbatim.
      await adapter.send(
        { subject: EMAIL_SUBJECT, text: EMAIL_TEXT, html: EMAIL_HTML },
        { to: 'notanemail' },
      );

      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      expect(logged).not.toContain('notanemail');
      expect(logged).toContain('******mail');
    });

    it('still reports success when the compiled message has no text', async () => {
      const { adapter, log } = setup('production');

      const result = await adapter.send({}, { to: 'user@example.com' });

      expect(result.success).toBe(true);
      expect(loggedText(log)).toContain('textLength=0');
    });
  });

  describe('constructor', () => {
    it('warns loudly when it is selected in production', () => {
      const { warn } = setup('production');

      const message = loggedText(warn);
      expect(message).toMatch(/email/i);
      expect(message).toMatch(/production/i);
    });

    it('stays silent outside production', () => {
      const { warn } = setup('development');

      expect(warn).not.toHaveBeenCalled();
    });

    it('stays silent when NODE_ENV is unset', () => {
      const { warn } = setup(undefined);

      expect(warn).not.toHaveBeenCalled();
    });
  });
});
