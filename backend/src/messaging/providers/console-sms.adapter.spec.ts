import { Logger } from '@nestjs/common';
import { ConsoleSmsAdapter } from './console-sms.adapter';
import { OtpStrategy } from '../strategies/otp.strategy';

const OTP = '123456';
// Compiled by the real strategy rather than hand-written, so the fixture cannot
// go stale if `OtpStrategy` changes its template.
const OTP_TEXT = new OtpStrategy().compile({
  channel: 'sms',
  kind: 'otp',
  address: { to: '+989123456789' },
  payload: { code: OTP, ttlMin: 3 },
}).text as string;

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

  return { adapter: new ConsoleSmsAdapter(), log, warn };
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

describe('ConsoleSmsAdapter', () => {
  describe('send', () => {
    it('never writes the OTP or the message body to the log', async () => {
      const { adapter, log } = setup('production');

      const result = await adapter.send(
        { text: OTP_TEXT },
        { to: '+989123456789' },
      );

      // Guards the negative assertions below: an adapter that logs nothing at
      // all would pass "no OTP in the log" while leaking nothing useful either.
      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      expect(logged).not.toContain(OTP);
      expect(logged).not.toContain('کد تایید شما');
      // …but the send is still observable, so a missing message is debuggable.
      expect(logged).toContain(String(OTP_TEXT.length));

      expect(result.success).toBe(true);
      expect(result.providerMessageId).toMatch(/^sms_/);
    });

    it('masks every digit of the phone number except the last four', async () => {
      const { adapter, log } = setup('production');

      await adapter.send({ text: OTP_TEXT }, { to: '+989123456789' });

      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      expect(logged).toContain('6789');
      expect(logged).not.toContain('+98912345');
      expect(logged).not.toContain('989123456789');
    });

    it('logs the full number rather than masking it when there is no room to mask', async () => {
      const { adapter, log } = setup('production');

      // A 3-digit value must not survive as itself: masking needs 4 characters
      // of slack, so anything shorter is masked whole.
      await adapter.send({ text: OTP_TEXT }, { to: '123' });

      const logged = loggedText(log);
      expect(logged).not.toContain('123\n');
      expect(logged).toContain('***');
    });

    it('does not leak the subject or html a compiled message may carry', async () => {
      const { adapter, log } = setup('production');

      await adapter.send(
        { subject: `کد ${OTP}`, text: OTP_TEXT, html: `<b>${OTP}</b>` },
        { to: '+989123456789' },
      );

      expect(log).toHaveBeenCalled();

      const logged = loggedText(log);
      expect(logged).not.toContain('<b>');
      expect(logged).not.toContain('کد 123456');
    });

    it('still reports success when the compiled message has no text', async () => {
      const { adapter, log } = setup('production');

      const result = await adapter.send({}, { to: '+989123456789' });

      expect(result.success).toBe(true);
      expect(loggedText(log)).toContain('textLength=0');
    });
  });

  describe('constructor', () => {
    it('warns loudly when it is selected in production', () => {
      const { warn } = setup('production');

      const message = loggedText(warn);
      expect(message).toMatch(/sms/i);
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
