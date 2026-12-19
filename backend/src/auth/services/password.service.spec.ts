import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { PasswordService } from './password.service';

const userId = randomUUID();
const PHONE = '09123456789';
const OLD_HASH = bcrypt.hashSync('old-secret', 4);

function setup() {
  const userService = {
    findById: jest.fn(),
    findByPhone: jest.fn(),
    updatePassword: jest.fn().mockResolvedValue(undefined),
  };
  const otpService = {
    verifyOtp: jest.fn(),
  };
  const tokenService = {
    revokeAllSessions: jest.fn().mockResolvedValue(0),
  };
  const service = new PasswordService(
    userService as never,
    otpService as never,
    tokenService as never,
  );
  return { service, userService, otpService, tokenService };
}

/** A plain Prisma row, not a Mongoose document. */
function mockUser(overrides: Record<string, unknown> = {}) {
  return {
    id: userId,
    phonenumber: PHONE,
    password: undefined as unknown,
    ...overrides,
  };
}

/** Both success paths must revoke *after* the new hash is written. */
function expectRevokedAfterUpdate(
  userService: ReturnType<typeof setup>['userService'],
  tokenService: ReturnType<typeof setup>['tokenService'],
) {
  expect(tokenService.revokeAllSessions).toHaveBeenCalledWith(userId);
  expect(userService.updatePassword.mock.invocationCallOrder[0]).toBeLessThan(
    tokenService.revokeAllSessions.mock.invocationCallOrder[0],
  );
}

describe('PasswordService', () => {
  describe('setPassword', () => {
    it('sets a first-time password without asking for the current one', async () => {
      const { service, userService, tokenService } = setup();
      userService.findById.mockResolvedValue(mockUser());

      const result = await service.setPassword(userId, {
        newPassword: 'new-secret-1',
      } as never);

      expect(userService.findById).toHaveBeenCalledWith(userId, true);
      expect(userService.updatePassword).toHaveBeenCalledWith(
        userId,
        'new-secret-1',
      );
      expectRevokedAfterUpdate(userService, tokenService);
      expect(result).toEqual({ hadPassword: false });
    });

    it('changes the password when the current one matches', async () => {
      const { service, userService, tokenService } = setup();
      userService.findById.mockResolvedValue(mockUser({ password: OLD_HASH }));

      const result = await service.setPassword(userId, {
        password: 'old-secret',
        newPassword: 'new-secret-2',
      } as never);

      expect(userService.updatePassword).toHaveBeenCalledWith(
        userId,
        'new-secret-2',
      );
      expectRevokedAfterUpdate(userService, tokenService);
      expect(result).toEqual({ hadPassword: true });
    });

    it('reports a missing user as absent and writes nothing', async () => {
      const { service, userService, tokenService } = setup();
      userService.findById.mockResolvedValue(null);

      await expect(
        service.setPassword(userId, { newPassword: 'new-secret-3' } as never),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(userService.updatePassword).not.toHaveBeenCalled();
      expect(tokenService.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('requires the current password when one is already set', async () => {
      const { service, userService, tokenService } = setup();
      userService.findById.mockResolvedValue(mockUser({ password: OLD_HASH }));

      await expect(
        service.setPassword(userId, { newPassword: 'new-secret-4' } as never),
      ).rejects.toBeInstanceOf(BadRequestException);

      // The old hash must stay untouched: no write.
      expect(userService.updatePassword).not.toHaveBeenCalled();
      expect(tokenService.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('rejects a wrong current password and writes nothing', async () => {
      const { service, userService, tokenService } = setup();
      userService.findById.mockResolvedValue(mockUser({ password: OLD_HASH }));

      await expect(
        service.setPassword(userId, {
          password: 'wrong-secret',
          newPassword: 'new-secret-5',
        } as never),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(userService.updatePassword).not.toHaveBeenCalled();
      expect(tokenService.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('ignores a supplied current password when none was stored', async () => {
      const { service, userService, tokenService } = setup();
      userService.findById.mockResolvedValue(mockUser());

      // There is no hash to verify against, so the supplied current password
      // is not a credential — the first set still succeeds. The reported
      // state comes from the stored hash, never from the submitted field:
      // this is a first-time set, so the controller must say "password set".
      const result = await service.setPassword(userId, {
        password: 'any-supplied',
        newPassword: 'new-secret-6',
      } as never);

      expect(userService.updatePassword).toHaveBeenCalledWith(
        userId,
        'new-secret-6',
      );
      expectRevokedAfterUpdate(userService, tokenService);
      expect(result).toEqual({ hadPassword: false });
    });
  });

  describe('forgotPassword', () => {
    it('resets the password after a valid OTP', async () => {
      const { service, userService, otpService, tokenService } = setup();
      otpService.verifyOtp.mockResolvedValue(true);
      userService.findByPhone.mockResolvedValue(
        mockUser({ password: OLD_HASH }),
      );

      await service.forgotPassword({
        phonenumber: PHONE,
        otp: '123456',
        password: 'brand-new-1',
      } as never);

      expect(otpService.verifyOtp).toHaveBeenCalledWith(PHONE, '123456');
      expect(userService.findByPhone).toHaveBeenCalledWith(PHONE, true);
      expect(userService.updatePassword).toHaveBeenCalledWith(
        userId,
        'brand-new-1',
      );
      expectRevokedAfterUpdate(userService, tokenService);
    });

    it('rejects an invalid OTP without touching the user store', async () => {
      const { service, userService, otpService, tokenService } = setup();
      otpService.verifyOtp.mockResolvedValue(false);

      await expect(
        service.forgotPassword({
          phonenumber: PHONE,
          otp: '000000',
          password: 'brand-new-2',
        } as never),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(userService.findByPhone).not.toHaveBeenCalled();
      expect(userService.updatePassword).not.toHaveBeenCalled();
      expect(tokenService.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('reports a missing user as absent and writes nothing', async () => {
      const { service, userService, otpService, tokenService } = setup();
      otpService.verifyOtp.mockResolvedValue(true);
      userService.findByPhone.mockResolvedValue(null);

      await expect(
        service.forgotPassword({
          phonenumber: PHONE,
          otp: '123456',
          password: 'brand-new-3',
        } as never),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(userService.updatePassword).not.toHaveBeenCalled();
      expect(tokenService.revokeAllSessions).not.toHaveBeenCalled();
    });
  });
});
