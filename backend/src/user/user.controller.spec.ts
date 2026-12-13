import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { UserController } from './user.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { DataResult, MessageResult } from 'src/common/response/result';

const ownerId = randomUUID();
const otherId = randomUUID();
const phone = '09111111111';
const otp = '123456';
const email = 'ali@example.com';

function setup() {
  const userService = {
    checkPhone: jest.fn(),
    getUser: jest.fn(),
    updateUserInfo: jest.fn(),
    verifyContact: jest.fn(),
  };
  // `POST /user/update` carries `@UploadForm`; the interceptor writes and
  // replaces the file, so the handler never calls the upload service itself.
  const uploadService = { saveFile: jest.fn() };
  const controller = new UserController(
    userService as never,
    uploadService as never,
    new ResponseFactory(),
  );
  return { controller, userService, uploadService };
}

/** A Fastify request whose decoded JWT identifies the caller. */
function authedRequest() {
  return { user: { userId: ownerId } } as never;
}

/** What `@User()` hands a handler — identity comes from the token only. */
function authedPayload() {
  return { userId: ownerId } as never;
}

/** `POST /user/check-phone` takes the signup DTO: the phone number alone. */
function phoneDto() {
  return { phonenumber: phone } as never;
}

function profileDto(overrides: Record<string, unknown> = {}) {
  return { name: 'Ali', ...overrides } as never;
}

function emailDto(overrides: Record<string, unknown> = {}) {
  return { otp, email, ...overrides } as never;
}

function phonenumberDto(overrides: Record<string, unknown> = {}) {
  return { otp, phonenumber: phone, ...overrides } as never;
}

function badOtp() {
  return new BadRequestException('user.invalid_or_expired_otp');
}

function userNotFound() {
  return new NotFoundException('user.user_not_found');
}

describe('UserController', () => {
  describe('checkPhone', () => {
    it('answers the signup probe with only whether the phone exists', async () => {
      const { controller, userService } = setup();
      userService.checkPhone.mockResolvedValue({
        exists: false,
        hasPassword: false,
      });

      const result = await controller.checkPhone(phoneDto());

      expect(userService.checkPhone).toHaveBeenCalledWith(phone);
      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toEqual({ exists: false, hasPassword: false });
    });

    it('tells an already registered phone apart from a fresh one', async () => {
      const { controller, userService } = setup();
      userService.checkPhone.mockResolvedValue({
        exists: true,
        hasPassword: true,
      });

      const result = await controller.checkPhone(phoneDto());

      expect(result).toBeInstanceOf(DataResult);
      expect(result.data).toEqual({ exists: true, hasPassword: true });
    });
  });

  describe('getMe', () => {
    it('reads the profile of the authenticated caller only', async () => {
      const { controller, userService } = setup();
      userService.getUser.mockResolvedValue({ user: { _id: ownerId } });

      const result = await controller.getMe(authedRequest());

      expect(userService.getUser).toHaveBeenCalledTimes(1);
      expect(userService.getUser).toHaveBeenCalledWith(ownerId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('user.info_sent_successfully');
      expect(result.data).toEqual({ user: { _id: ownerId } });
    });

    it('propagates an unknown user instead of returning an empty profile', async () => {
      const { controller, userService } = setup();
      userService.getUser.mockRejectedValue(userNotFound());

      const failure = controller.getMe(authedRequest());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      // One lookup, no retry, and no other route reached out behind it.
      expect(userService.getUser).toHaveBeenCalledTimes(1);
      expect(userService.updateUserInfo).not.toHaveBeenCalled();
    });
  });

  describe('updateProfile', () => {
    it('updates the caller named by the token, never an id in the body', async () => {
      const { controller, userService, uploadService } = setup();
      userService.updateUserInfo.mockResolvedValue({
        otpSent: { email: false, phonenumber: false },
      });
      const dto = profileDto({ id: otherId });

      const result = await controller.updateProfile(dto, authedPayload(), {
        id: 'req-1',
      } as never);

      expect(userService.updateUserInfo).toHaveBeenCalledTimes(1);
      expect(userService.updateUserInfo).toHaveBeenCalledWith(
        ownerId,
        dto,
        'req-1',
      );
      expect(userService.getUser).not.toHaveBeenCalled();
      // `@UploadForm` is an interceptor concern; the handler must not write files.
      expect(uploadService.saveFile).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('user.info_updated_successfully');
    });

    it('propagates a rejected update instead of reporting a false success', async () => {
      const { controller, userService } = setup();
      userService.updateUserInfo.mockRejectedValue(userNotFound());

      const failure = controller.updateProfile(
        profileDto({ name: 'Sara' }),
        authedPayload(),
        { id: 'req-1' } as never,
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      // One attempt, no retry, and no contact verification on the way out.
      expect(userService.updateUserInfo).toHaveBeenCalledTimes(1);
      expect(userService.verifyContact).not.toHaveBeenCalled();
    });
  });

  describe('verifyEmail', () => {
    it('verifies the address against the authenticated caller', async () => {
      const { controller, userService } = setup();
      userService.verifyContact.mockResolvedValue({ user: { _id: ownerId } });

      const dto = emailDto();
      const result = await controller.verifyEmail(authedRequest(), dto);

      expect(userService.verifyContact).toHaveBeenCalledWith({
        userId: ownerId,
        type: 'email',
        otp,
        value: email,
      });
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('user.email_changed_successfully');
    });

    it('surfaces a wrong otp without touching the profile', async () => {
      const { controller, userService } = setup();
      userService.verifyContact.mockRejectedValue(badOtp());

      const failure = controller.verifyEmail(
        authedRequest(),
        emailDto({ otp: '000000' }),
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      // One verification attempt, no retry, no other route reached out.
      expect(userService.verifyContact).toHaveBeenCalledTimes(1);
      expect(userService.updateUserInfo).not.toHaveBeenCalled();
    });
  });

  describe('verifyPhonenumber', () => {
    it('verifies the phone number against the authenticated caller', async () => {
      const { controller, userService } = setup();
      userService.verifyContact.mockResolvedValue({ user: { _id: ownerId } });

      const dto = phonenumberDto();
      const result = await controller.verifyPhonenumber(authedRequest(), dto);

      expect(userService.verifyContact).toHaveBeenCalledWith({
        userId: ownerId,
        type: 'phonenumber',
        otp,
        value: phone,
      });
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('user.phone_changed_successfully');
    });

    it('never falls back to the email verification path', async () => {
      const { controller, userService } = setup();
      userService.verifyContact.mockRejectedValue(badOtp());

      const failure = controller.verifyPhonenumber(
        authedRequest(),
        phonenumberDto({ otp: '000000' }),
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      // The phone route never retries and never reuses the email arguments.
      expect(userService.verifyContact).toHaveBeenCalledTimes(1);
      expect(userService.verifyContact).toHaveBeenCalledWith({
        userId: ownerId,
        type: 'phonenumber',
        otp: '000000',
        value: phone,
      });
    });
  });
});
