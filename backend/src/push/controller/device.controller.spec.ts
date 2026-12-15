import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';
import { DeviceController } from './device.controller';
import { RegisterDeviceDto } from '../dto/register-device.dto';
import { DeviceIdParamDto } from '../dto/device-id.param.dto';

const userId = randomUUID();
const deviceId = randomUUID();
const sessionId = 'sid-1';

function setup() {
  const devices = {
    register: jest.fn(),
    revoke: jest.fn(),
    revokeBySession: jest.fn(),
    revokeAll: jest.fn(),
  };
  const controller = new DeviceController(
    devices as never,
    new ResponseFactory(),
  );
  return { controller, devices };
}

type Handler = (...args: never[]) => unknown;

/**
 * A controller method read as a function value: `@Roles(...)` stores its
 * metadata on that function, and `Reflect.get` keeps the reference bound-free
 * (the method is never called, so `this` is irrelevant).
 */
function handlerOf(name: 'register' | 'revoke'): Handler {
  return Reflect.get(DeviceController.prototype, name) as Handler;
}

/**
 * The real `RolesGuard` against the real `@Roles(...)` metadata of a handler:
 * `true` is the route running, `false` is the 403 Nest raises.
 */
function roleAllows(role: string, handler: Handler): boolean {
  const guard = new RolesGuard(new Reflector());
  const context = {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  };
  return guard.canActivate(context as never);
}

describe('DeviceController', () => {
  describe('role matrix', () => {
    it('keeps employee tokens out of both routes (403 via RolesGuard)', () => {
      // A Device row is a User FK and an employee JWT carries an Employee id,
      // so the role guard is the boundary, not an owner indirection.
      expect(roleAllows('employee', handlerOf('register'))).toBe(false);
      expect(roleAllows('employee', handlerOf('revoke'))).toBe(false);
    });

    it('admits the owner and the admin on both routes', () => {
      expect(roleAllows('user', handlerOf('register'))).toBe(true);
      expect(roleAllows('admin', handlerOf('register'))).toBe(true);
      expect(roleAllows('user', handlerOf('revoke'))).toBe(true);
      expect(roleAllows('admin', handlerOf('revoke'))).toBe(true);
    });
  });

  describe('register', () => {
    it('forwards the token, platform and access-token session, and returns the registered key', async () => {
      const { controller, devices } = setup();
      const body: RegisterDeviceDto = {
        token: 'fcm-token-abcdefghijklmnopqrstuvwxyz',
        platform: 'android',
      };
      const registered = {
        id: deviceId,
        platform: 'android',
        lastSeenAt: '2026-12-15T10:00:00.000Z',
        createdAt: '2026-12-15T09:00:00.000Z',
      };
      devices.register.mockResolvedValue(registered);

      const result = await controller.register(
        { userId, sid: sessionId } as never,
        body,
      );

      expect(devices.register).toHaveBeenCalledWith(
        userId,
        body.token,
        body.platform,
        sessionId,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('push.device_registered');
      expect(result.data).toEqual(registered);
    });

    it('registers without a session when the access token carries no sid', async () => {
      const { controller, devices } = setup();
      devices.register.mockResolvedValue({ id: deviceId });

      await controller.register({ userId } as never, {
        token: 'fcm-token-abcdefghijklmnopqrstuvwxyz',
        platform: 'android',
      });

      expect(devices.register).toHaveBeenCalledWith(
        userId,
        expect.any(String),
        'android',
        undefined,
      );
    });
  });

  describe('revoke', () => {
    it('forwards the id and owner, and returns the revoked key with no data', async () => {
      const { controller, devices } = setup();
      const param: DeviceIdParamDto = { id: deviceId };
      devices.revoke.mockResolvedValue(undefined);

      const result = await controller.revoke({ userId } as never, param);

      expect(devices.revoke).toHaveBeenCalledWith(deviceId, userId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('push.device_revoked');
      expect(result.data).toBeNull();
    });

    it('propagates the 404 for a foreign or missing id', async () => {
      const { controller, devices } = setup();
      devices.revoke.mockRejectedValue(
        new NotFoundException('push.device_not_found'),
      );

      const failure = controller.revoke({ userId } as never, { id: deviceId });

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('push.device_not_found');
    });
  });
});
