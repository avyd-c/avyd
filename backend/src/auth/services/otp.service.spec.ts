import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { __resetRedisGuardLogThrottle } from 'src/common/utils/redis-guard.util';
import { OtpService } from './otp.service';

const PHONE = '09123456789';
const EMAIL = 'user@example.com';

/** What a log reader could see, flattened. `Logger` takes varargs. */
function loggedText(mock: jest.SpyInstance): string {
  const calls = mock.mock.calls as unknown as unknown[][];
  return calls.map((args) => args.map((a) => String(a)).join(' ')).join('\n');
}

function spyOnErrorLog() {
  return jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
}

function spyOnLog() {
  return jest
    .spyOn(Logger.prototype, 'log')
    .mockImplementation(() => undefined);
}

function setup() {
  const store = new Map<string, unknown>();
  const cache = {
    get: jest.fn(
      (key: string): Promise<unknown> =>
        Promise.resolve(store.get(key) ?? null),
    ),
    set: jest.fn((key: string, value: unknown): Promise<void> => {
      store.set(key, value);
      return Promise.resolve();
    }),
    del: jest.fn((key: string): Promise<void> => {
      store.delete(key);
      return Promise.resolve();
    }),
  };
  const messaging = {
    send: jest.fn().mockResolvedValue({ success: true }),
  };
  const error = spyOnErrorLog();
  const log = spyOnLog();
  const service = new OtpService(cache as never, messaging as never);
  return { service, cache, messaging, store, error, log };
}

describe('OtpService', () => {
  beforeEach(() => {
    // The guard throttles its log line process-wide, so each test starts with
    // the window open; otherwise only the first test to trip it would log.
    __resetRedisGuardLogThrottle();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    __resetRedisGuardLogThrottle();
  });

  describe('generateOtp', () => {
    it('stores a six digit code under otp:<key> for later verification', async () => {
      const { service, cache } = setup();

      const otp = await service.generateOtp(PHONE);

      expect(otp).toMatch(/^\d{6}$/);
      expect(cache.set).toHaveBeenCalledWith(`otp:${PHONE}`, otp, 180000);
    });

    it('honours the caller supplied ttl', async () => {
      const { service, cache } = setup();

      const otp = await service.generateOtp(PHONE, 60000);

      expect(cache.set).toHaveBeenCalledWith(`otp:${PHONE}`, otp, 60000);
    });

    it('never returns a code the store could not accept', async () => {
      const { service, cache, store } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.generateOtp(PHONE)).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(cache.set).toHaveBeenCalled();
      expect(store.has(`otp:${PHONE}`)).toBe(false);
    });

    it('never writes the code or the address to the log when Redis is down', async () => {
      const { service, cache, error } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.generateOtp(PHONE)).rejects.toThrow(
        ServiceUnavailableException,
      );

      const logged = loggedText(error);
      // Guards the negative assertions below: a guard that logged nothing at all
      // would pass all three while leaving the outage undebuggable.
      expect(logged).toContain('otp.service');
      expect(logged).not.toContain(PHONE);
      expect(logged).not.toContain(EMAIL);
      expect(logged).not.toMatch(/\d{6}/);
    });
  });

  describe('verifyOtp', () => {
    it('accepts the correct code and consumes it so it cannot be replayed', async () => {
      const { service, cache, store } = setup();
      const otp = await service.generateOtp(PHONE);

      await expect(service.verifyOtp(PHONE, otp)).resolves.toBe(true);

      expect(cache.del).toHaveBeenCalledWith(`otp:${PHONE}`);
      expect(store.has(`otp:${PHONE}`)).toBe(false);
    });

    it('rejects a wrong code without consuming the stored one', async () => {
      const { service, cache, store } = setup();
      await service.generateOtp(PHONE);

      await expect(service.verifyOtp(PHONE, '000000')).resolves.toBe(false);

      expect(cache.del).not.toHaveBeenCalled();
      expect(store.has(`otp:${PHONE}`)).toBe(true);
    });

    it('rejects an expired code without consuming anything', async () => {
      const { service, cache } = setup();
      // Nothing was ever stored (or the TTL already dropped it): the cache
      // reads back null, which must verify as a plain mismatch, not a throw.
      await expect(service.verifyOtp(PHONE, '123456')).resolves.toBe(false);

      expect(cache.del).not.toHaveBeenCalled();
    });

    it('never verifies when the stored code cannot be read', async () => {
      const { service, cache, store } = setup();
      const otp = await service.generateOtp(PHONE);
      cache.get.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.verifyOtp(PHONE, otp)).rejects.toThrow(
        ServiceUnavailableException,
      );

      // Failing open here would authenticate anyone who guessed six digits: the
      // unread code is not consumed and no verdict is handed back at all.
      expect(cache.del).not.toHaveBeenCalled();
      expect(store.has(`otp:${PHONE}`)).toBe(true);
    });

    it('fails the verification when the code cannot be consumed', async () => {
      const { service, cache, store } = setup();
      const otp = await service.generateOtp(PHONE);
      cache.del.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.verifyOtp(PHONE, otp)).rejects.toThrow(
        ServiceUnavailableException,
      );

      // The caller must not be told the code was accepted: it is still in the
      // store, so reporting success would promise a one-shot code that is not
      // one shot.
      expect(cache.del).toHaveBeenCalledWith(`otp:${PHONE}`);
      expect(store.has(`otp:${PHONE}`)).toBe(true);
    });
  });

  describe('sendOtpSms', () => {
    it('delivers the code it just stored', async () => {
      const { service, messaging } = setup();

      await service.sendOtpSms(PHONE);

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'otp', channel: 'sms' }),
      );
    });

    it('never writes the code to the log', async () => {
      const { service, messaging, log } = setup();

      await service.sendOtpSms(PHONE);

      // Whoever delivered the code holds a live one-time password; anyone with
      // read access to the host logs would otherwise be able to take an
      // account over with it.
      const calls = messaging.send.mock.calls as unknown as unknown[][];
      const sent = calls[0][0] as { payload: { code: string } };
      expect(sent.payload.code).toMatch(/^\d{6}$/);
      expect(loggedText(log)).not.toContain(sent.payload.code);
    });

    it('never sends a code the store could not accept', async () => {
      const { service, cache, messaging, store } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.sendOtpSms(PHONE)).rejects.toThrow(
        ServiceUnavailableException,
      );

      // A code that was never stored could never be verified: the request must
      // fail closed rather than text the user a dead code.
      expect(messaging.send).not.toHaveBeenCalled();
      expect(store.has(`otp:${PHONE}`)).toBe(false);
    });
  });

  describe('sendOtpEmail', () => {
    it('delivers the code it just stored', async () => {
      const { service, cache, messaging } = setup();

      await service.sendOtpEmail(EMAIL);

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'otp', channel: 'email' }),
      );
      // The email path namespaces the code the same way the SMS path does.
      expect(cache.set).toHaveBeenCalledWith(
        `otp:${EMAIL}`,
        expect.stringMatching(/^\d{6}$/),
        expect.any(Number),
      );
    });

    it('never sends an email when Redis cannot store the code', async () => {
      const { service, cache, messaging, store } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.sendOtpEmail(EMAIL)).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(messaging.send).not.toHaveBeenCalled();
      expect(store.has(`otp:${EMAIL}`)).toBe(false);
    });
  });
});
