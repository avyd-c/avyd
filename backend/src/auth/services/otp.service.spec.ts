import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { __resetRedisGuardLogThrottle } from 'src/common/utils/redis-guard.util';
import { atomicCacheMock } from './atomic-cache.mock';
import { OtpService } from './otp.service';

// Node's `crypto` exports are non-configurable getters, so a spy cannot wrap
// `randomInt`; the module itself is mocked and the call arguments asserted.
jest.mock('crypto', () => ({
  ...jest.requireActual<typeof import('crypto')>('crypto'),
  randomInt: jest.fn(() => 123456),
}));

const PHONE = '09123456789';
const EMAIL = 'user@example.com';
const ATTEMPTS_TTL = 180000;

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
  // Keyv stores every value as `{"value":...,"expires":...}`; the OTP script
  // reads that raw string with GET, so the suite must model the serialization.
  const { cache, values } = atomicCacheMock({ serialized: true });
  const messaging = {
    send: jest.fn().mockResolvedValue({ success: true }),
  };
  const error = spyOnErrorLog();
  const log = spyOnLog();
  const service = new OtpService(cache as never, messaging as never);
  return { service, cache, messaging, values, error, log };
}

describe('OtpService', () => {
  beforeEach(() => {
    __resetRedisGuardLogThrottle();
    jest.mocked(randomInt).mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    __resetRedisGuardLogThrottle();
  });

  describe('generateOtp', () => {
    it('uses the crypto CSPRNG for the six digit code', async () => {
      const { service } = setup();
      const otp = await service.generateOtp(PHONE);

      expect(randomInt).toHaveBeenCalledWith(100000, 1000000);
      expect(otp).toBe('123456');
    });

    it('returns a six digit code from a real CSPRNG draw', async () => {
      const { service, cache } = setup();
      const actual = jest.requireActual<typeof import('crypto')>('crypto');
      jest
        .mocked(randomInt)
        .mockImplementationOnce(() => actual.randomInt(100000, 1000000));

      const otp = await service.generateOtp(PHONE);

      expect(otp).toMatch(/^\d{6}$/);
      expect(cache.set).toHaveBeenCalledWith(`otp:${PHONE}`, otp, 180000);
    });

    it('stores a six digit code under otp:<key> for later verification', async () => {
      const { service, cache } = setup();

      const otp = await service.generateOtp(PHONE);

      expect(otp).toMatch(/^\d{6}$/);
      expect(cache.set).toHaveBeenCalledWith(`otp:${PHONE}`, otp, 180000);
    });

    it('resets the per-phone attempts counter when a new code is issued', async () => {
      const { service, cache } = setup();

      await service.generateOtp(PHONE, 60000);

      expect(cache.set).toHaveBeenCalledWith(`otp-attempts:${PHONE}`, 0, 60000);
    });

    it('honours the caller supplied ttl', async () => {
      const { service, cache } = setup();

      const otp = await service.generateOtp(PHONE, 60000);

      expect(cache.set).toHaveBeenCalledWith(`otp:${PHONE}`, otp, 60000);
    });

    it('never returns a code the store could not accept', async () => {
      const { service, cache, values } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.generateOtp(PHONE)).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(cache.set).toHaveBeenCalled();
      expect(values.has(`otp:${PHONE}`)).toBe(false);
    });

    it('never writes the code or the address to the log when Redis is down', async () => {
      const { service, cache, error } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.generateOtp(PHONE)).rejects.toThrow(
        ServiceUnavailableException,
      );

      const logged = loggedText(error);
      expect(logged).toContain('otp.service');
      expect(logged).not.toContain(PHONE);
      expect(logged).not.toContain(EMAIL);
      expect(logged).not.toMatch(/\d{6}/);
    });
  });

  describe('verifyOtp', () => {
    it('accepts the correct code and consumes it so it cannot be replayed', async () => {
      const { service, cache, values } = setup();
      const otp = await service.generateOtp(PHONE);

      await expect(service.verifyOtp(PHONE, otp)).resolves.toBe(true);

      expect(cache.eval).toHaveBeenCalledWith(expect.any(String), {
        keys: [`otp:${PHONE}`, `otp-attempts:${PHONE}`],
        arguments: [otp, String(ATTEMPTS_TTL)],
      });
      expect(values.has(`otp:${PHONE}`)).toBe(false);
      await expect(service.verifyOtp(PHONE, otp)).resolves.toBe(false);
    });

    it('unwraps the Keyv envelope the cache writes around the code', async () => {
      // Keyv stores `{"value":...,"expires":...}`, so the script's GET returns
      // JSON, never the bare digits. Comparing the raw string rejected every
      // valid code (#93), so the envelope itself is part of this rule.
      const { service, values } = setup();
      const otp = await service.generateOtp(PHONE);

      expect(JSON.parse(String(values.get(`otp:${PHONE}`)))).toMatchObject({
        value: otp,
      });
      await expect(service.verifyOtp(PHONE, otp)).resolves.toBe(true);
    });

    it('lets only one of two concurrent verifies succeed', async () => {
      const { service } = setup();
      const otp = await service.generateOtp(PHONE);

      const results = await Promise.all([
        service.verifyOtp(PHONE, otp),
        service.verifyOtp(PHONE, otp),
      ]);

      expect(results.filter((ok) => ok)).toHaveLength(1);
    });

    it('rejects a wrong code without consuming the stored one', async () => {
      const { service, values } = setup();
      await service.generateOtp(PHONE);

      await expect(service.verifyOtp(PHONE, '000000')).resolves.toBe(false);

      expect(values.has(`otp:${PHONE}`)).toBe(true);
      expect(values.get(`otp-attempts:${PHONE}`)).toBe('1');
    });

    it('rejects an expired code without consuming anything', async () => {
      const { service, cache } = setup();
      await expect(service.verifyOtp(PHONE, '123456')).resolves.toBe(false);

      expect(cache.eval).toHaveBeenCalled();
    });

    it('invalidates the code after five wrong attempts per phone', async () => {
      const { service, values } = setup();
      const otp = await service.generateOtp(PHONE);

      for (let i = 0; i < 5; i += 1) {
        await expect(service.verifyOtp(PHONE, '000000')).resolves.toBe(false);
      }

      expect(values.has(`otp:${PHONE}`)).toBe(false);
      expect(values.has(`otp-attempts:${PHONE}`)).toBe(false);
      await expect(service.verifyOtp(PHONE, otp)).resolves.toBe(false);
    });

    it('does not count attempts against a different phone', async () => {
      const { service, cache, values } = setup();
      const otp = await service.generateOtp(PHONE);
      const otherOtp = await service.generateOtp(EMAIL);

      for (let i = 0; i < 5; i += 1) {
        await service.verifyOtp(EMAIL, '000000');
      }

      expect(values.has(`otp:${EMAIL}`)).toBe(false);
      await expect(cache.get(`otp-attempts:${PHONE}`)).resolves.toBe(0);
      await expect(service.verifyOtp(PHONE, otp)).resolves.toBe(true);
      // The other phone's code was invalidated by its own five wrong guesses.
      await expect(service.verifyOtp(EMAIL, otherOtp)).resolves.toBe(false);
    });

    it('never verifies when the atomic consume cannot run', async () => {
      const { service, cache, values } = setup();
      const otp = await service.generateOtp(PHONE);
      cache.eval.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.verifyOtp(PHONE, otp)).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(values.has(`otp:${PHONE}`)).toBe(true);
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

      const calls = messaging.send.mock.calls as unknown as unknown[][];
      const sent = calls[0][0] as { payload: { code: string } };
      expect(sent.payload.code).toMatch(/^\d{6}$/);
      expect(loggedText(log)).not.toContain(sent.payload.code);
    });

    it('never sends a code the store could not accept', async () => {
      const { service, cache, messaging } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.sendOtpSms(PHONE)).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(messaging.send).not.toHaveBeenCalled();
    });
  });

  describe('sendOtpEmail', () => {
    it('delivers the code it just stored', async () => {
      const { service, cache, messaging } = setup();

      await service.sendOtpEmail(EMAIL);

      expect(messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'otp', channel: 'email' }),
      );
      expect(cache.set).toHaveBeenCalledWith(
        `otp:${EMAIL}`,
        expect.stringMatching(/^\d{6}$/),
        expect.any(Number),
      );
    });

    it('never sends an email when Redis cannot store the code', async () => {
      const { service, cache, messaging } = setup();
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.sendOtpEmail(EMAIL)).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(messaging.send).not.toHaveBeenCalled();
    });
  });
});
