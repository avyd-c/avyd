import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Device } from '../../generated/prisma/client';
import {
  isPrismaCode,
  isUniqueViolation,
  PRISMA_NOT_FOUND,
} from '../../common/prisma/prisma-errors';
import { DevicePlatform } from '../dto/register-device.dto';
import { DeviceResponse } from '../push.types';
import { DeviceRepository } from './device.repository';

/**
 * How many times a lost insert race is retried before the collision is
 * surfaced. One retry covers the real race; the second covers a row that was
 * deleted between the failed insert and the re-read. A device token cannot
 * churn faster than that without something being wrong.
 */
const REGISTER_RACE_RETRIES = 2;

/**
 * Registration and revocation of push devices.
 *
 * The owner is always the authenticated user: a device row points at a User,
 * and an employee token carries an Employee id, so the route is closed to
 * employees by the role guard rather than by an owner indirection here.
 *
 * A token is a capability: it is stored as-is (FCM needs the raw value), never
 * logged, and never echoed by any method of this service.
 */
@Injectable()
export class DeviceService {
  constructor(private readonly repo: DeviceRepository) {}

  /**
   * Registers (or re-registers) one token for the caller.
   *
   * One token is one row (global unique index), so this is an upsert-by-token
   * with three outcomes:
   * - unknown token: insert it for the caller;
   * - existing row: refresh platform/session/lastSeenAt and lift a revocation
   *   (a re-register is the device saying "I am alive again");
   * - existing row owned by someone else and revoked: 409, never a write. A
   *   live token of another account is taken over instead, because a
   *   re-installed app can legitimately present a token the old account still
   *   holds.
   *
   * The unique index is the race arbiter: when two requests insert the same
   * token at once, the loser re-reads and lands on the update path instead of
   * surfacing the constraint error.
   */
  async register(
    userId: string,
    token: string,
    platform: DevicePlatform,
    sessionId?: string,
  ): Promise<DeviceResponse> {
    for (let attempt = 0; ; attempt++) {
      const existing = await this.repo.findByToken(token);

      if (existing) {
        return await this.refresh(existing, userId, token, platform, sessionId);
      }

      try {
        const created = await this.repo.create({
          userId,
          token,
          platform,
          sessionId: sessionId ?? null,
          lastSeenAt: new Date(),
        });
        return this.repo.toResponse(created);
      } catch (err) {
        // A P2002 on token means another request won the insert between our
        // read and our write: re-read on the next pass.
        if (isUniqueViolation(err) && attempt < REGISTER_RACE_RETRIES) continue;
        throw err;
      }
    }
  }

  /** The row already exists: apply the replay, un-revoke or takeover rules. */
  private async refresh(
    existing: Device,
    userId: string,
    token: string,
    platform: DevicePlatform,
    sessionId?: string,
  ): Promise<DeviceResponse> {
    // Another account's revoked token: the device must obtain a fresh token
    // before it can register again, so this is a conflict, not a takeover.
    if (existing.userId !== userId && existing.revokedAt != null) {
      throw new ConflictException('push.device_token_revoked');
    }

    const movingOwner = existing.userId !== userId;
    try {
      const updated = await this.repo.updateByToken(token, {
        // Only a cross-account register moves the row; a replay keeps it.
        ...(movingOwner ? { userId } : {}),
        platform,
        // A same-user replay without a sid keeps the stored session, so a
        // later logout can still revoke this device. A moved row takes the
        // caller's session (or none, when the access token carries no sid).
        sessionId: movingOwner
          ? (sessionId ?? null)
          : (sessionId ?? existing.sessionId),
        lastSeenAt: new Date(),
        revokedAt: null,
      });
      return this.repo.toResponse(updated);
    } catch (err) {
      // The row was deleted between the read and the write: report it absent
      // like every other ownership read, never as a 500.
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('push.device_not_found');
      }
      throw err;
    }
  }

  /**
   * Revokes one device of the caller. A missing or foreign id is a 404, never
   * a 403, so ids cannot be probed. Idempotent: revoking twice answers the
   * same message without a second write.
   */
  async revoke(id: string, userId: string): Promise<void> {
    const device = await this.repo.findByIdAndOwner(id, userId);
    if (!device) throw new NotFoundException('push.device_not_found');
    if (device.revokedAt != null) return;
    // The owner is repeated in the write itself, so a takeover between the
    // read above and this call cannot revoke the new owner's device.
    await this.repo.revoke(id, userId);
  }

  /**
   * Revokes every device of one session (logout). Never throws for zero rows:
   * a session with no registered device is the normal web case.
   */
  async revokeBySession(userId: string, sessionId: string): Promise<void> {
    if (!sessionId) return;
    await this.repo.revokeBySession(userId, sessionId);
  }

  /** Revokes every device of one user (sign-out everywhere). */
  async revokeAll(userId: string): Promise<void> {
    await this.repo.revokeAll(userId);
  }
}
