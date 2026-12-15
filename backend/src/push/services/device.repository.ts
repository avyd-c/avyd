import { Injectable } from '@nestjs/common';
import type { Device, Prisma } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import type { DevicePlatform } from '../dto/register-device.dto';
import { DeviceResponse } from '../push.types';

/** The columns an FCM send needs; never the whole device row. */
export interface ActiveDevice {
  id: string;
  token: string;
  platform: DevicePlatform;
}

@Injectable()
export class DeviceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Token uniqueness is global, so this is the one key every path reads. */
  findByToken(token: string): Promise<Device | null> {
    return this.prisma.device.findUnique({ where: { token } });
  }

  create(data: Prisma.DeviceUncheckedCreateInput): Promise<Device> {
    return this.prisma.device.create({ data });
  }

  /** Updates the row the token identifies, never a different row. */
  updateByToken(
    token: string,
    data: Prisma.DeviceUncheckedUpdateInput,
  ): Promise<Device> {
    return this.prisma.device.update({ where: { token }, data });
  }

  /** Ownership is part of the `where` clause: a foreign id reads as absent. */
  findByIdAndOwner(id: string, userId: string): Promise<Device | null> {
    const deviceId = toUuidOrNull(id);
    const ownerId = toUuidOrNull(userId);
    if (!deviceId || !ownerId) return Promise.resolve(null);
    return this.prisma.device.findFirst({
      where: { id: deviceId, userId: ownerId },
    });
  }

  /**
   * Revokes one device of one owner. Ownership is part of the `where` clause,
   * not a separate check: a row taken over by another account between a read
   * and this write can never be revoked by the old owner. `updateMany` keeps
   * "already revoked" a no-op instead of an error.
   */
  async revoke(id: string, userId: string): Promise<void> {
    const deviceId = toUuidOrNull(id);
    const ownerId = toUuidOrNull(userId);
    if (!deviceId || !ownerId) return;
    await this.prisma.device.updateMany({
      where: { id: deviceId, userId: ownerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Revokes the live devices of one session of one user. An empty session id
   * is refused here too: Prisma drops an `undefined` filter, which would turn
   * this into "revoke every device of the user".
   */
  async revokeBySession(userId: string, sessionId: string): Promise<void> {
    const ownerId = toUuidOrNull(userId);
    if (!ownerId || !sessionId) return;
    await this.prisma.device.updateMany({
      where: { userId: ownerId, sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Revokes every live device of one user (sign-out everywhere). */
  async revokeAll(userId: string): Promise<void> {
    const ownerId = toUuidOrNull(userId);
    if (!ownerId) return;
    await this.prisma.device.updateMany({
      where: { userId: ownerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** The FCM feed (#318): only live tokens, never the whole row. */
  async findActiveByOwner(userId: string): Promise<ActiveDevice[]> {
    const ownerId = toUuidOrNull(userId);
    if (!ownerId) return [];
    return this.prisma.device.findMany({
      where: { userId: ownerId, revokedAt: null },
      select: { id: true, token: true, platform: true },
    });
  }

  /** The wire shape; the token is deliberately absent. */
  toResponse(row: Device): DeviceResponse {
    return {
      id: row.id,
      platform: row.platform,
      lastSeenAt: row.lastSeenAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
