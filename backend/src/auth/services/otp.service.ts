import { Inject, Injectable } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from '@nestjs/cache-manager';
import { guardRedis } from 'src/common/utils/redis-guard.util';
import { MessagingService } from 'src/messaging/messaging.service';

@Injectable()
export class OtpService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly messaging: MessagingService,
  ) {}

  async generateOtp(key: string, ttl = 180000): Promise<string> {
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    // Fail-closed: an OTP that was never stored can never be verified, so a
    // Redis outage must refuse rather than text the user a dead code.
    await guardRedis(
      () => this.cache.set(`otp:${key}`, otp, ttl),
      'auth.redis_unavailable',
      'otp.service: cache.set otp',
    );
    return otp;
  }

  async verifyOtp(key: string, otp: string): Promise<boolean> {
    // Fail-closed: an unreadable OTP must never verify as a match, which would
    // authenticate anyone who guessed six digits while Redis is down.
    const cached = await guardRedis(
      () => this.cache.get<string>(`otp:${key}`),
      'auth.redis_unavailable',
      'otp.service: cache.get otp',
    );
    if (cached !== otp) return false;
    // Fail-closed: a code that cannot be consumed stays replayable until its
    // TTL, so the attempt must fail instead of being reported as verified.
    await guardRedis(
      () => this.cache.del(`otp:${key}`),
      'auth.redis_unavailable',
      'otp.service: cache.del otp consume',
    );
    return true;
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
