import { Inject, Injectable } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from '@nestjs/cache-manager';
import { randomInt } from 'crypto';
import { guardRedis } from 'src/common/utils/redis-guard.util';
import { MessagingService } from 'src/messaging/messaging.service';
import { evalAtomic, OTP_VERIFY_SCRIPT } from './redis-script.util';

/** Three minutes, the lifetime advertised to the user in the SMS payload. */
export const OTP_TTL_MS = 180_000;
const otpKey = (key: string) => `otp:${key}`;
const attemptsKey = (key: string) => `otp-attempts:${key}`;

@Injectable()
export class OtpService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly messaging: MessagingService,
  ) {}

  async generateOtp(key: string, ttl = OTP_TTL_MS): Promise<string> {
    // A CSPRNG: Math.random() is predictable and a six digit code is small
    // enough that an attacker can search the space if the generator leaks.
    const otp = randomInt(100000, 1000000).toString();
    // Fail-closed: an OTP that was never stored can never be verified, so a
    // Redis outage must refuse rather than text the user a dead code.
    await guardRedis(
      () => this.cache.set(otpKey(key), otp, ttl),
      'auth.redis_unavailable',
      'otp.service: cache.set otp',
    );
    // A fresh code starts with a fresh per-phone attempt budget: yesterday's
    // exhausted guesses must not lock the user out of today's code.
    await guardRedis(
      () => this.cache.set(attemptsKey(key), 0, ttl),
      'auth.redis_unavailable',
      'otp.service: cache.set otp attempts',
    );
    return otp;
  }

  /**
   * Reads, compares and deletes the code inside one Redis Lua script, together
   * with the per-phone failed-attempt counter. Two concurrent requests can
   * therefore never both see the same code, and a distributed attacker cannot
   * get unlimited guesses by rotating IPs.
   */
  async verifyOtp(key: string, otp: string): Promise<boolean> {
    const verdict = await evalAtomic(
      this.cache,
      OTP_VERIFY_SCRIPT,
      [otpKey(key), attemptsKey(key)],
      [otp, String(OTP_TTL_MS)],
      'auth.redis_unavailable',
      'otp.service: redis consume otp',
    );
    // Only the script's success verdict accepts a code. Anything else — an
    // expired code, a wrong guess, an exhausted budget, an unexpected reply —
    // fails closed.
    return verdict === 1;
  }

  async sendOtpSms(phone: string) {
    const otp = await this.generateOtp(phone);
    // The code reaches the owner through the SMS adapter and nowhere else:
    // logs are readable by anyone with access to the host, and an OTP is a
    // live one-time password for the account.
    return this.messaging.send({
      kind: 'otp',
      address: { to: phone },
      payload: { code: otp, ttlMin: 3 },
      channel: 'sms',
    });
  }

  async sendOtpEmail(email: string) {
    const otp = await this.generateOtp(email);
    return this.messaging.send({
      kind: 'otp',
      address: { to: email },
      payload: { code: otp, ttlMin: 3 },
      channel: 'email',
    });
  }
}
