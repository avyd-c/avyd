import {
  BadRequestException,
  ConflictException,
  ValidationPipe,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  blankStringToAbsent,
  UpdateUserInfoDto,
} from './dto/update-user-info.dto';
import { plainToInstance } from 'class-transformer';
import { ListUsersQueryDto } from './dto/list-users.dto';
import { UserService } from './services/user.service';

const userId = randomUUID();
const phone = '09111111111';
const otherPhone = '09999999999';
const takenPhone = '09121234567';
const email = 'ali@example.com';
const otherEmail = 'sara@example.com';
const logo = './uploads/logos/logo.png';
const newLogo = './uploads/logos/new.png';
const otp = '123456';

function setup() {
  const userRepo = {
    create: jest.fn(),
    findByPhone: jest.fn(),
    findById: jest.fn(),
    updateUser: jest.fn(),
    getUsers: jest.fn(),
    deleteUser: jest.fn(),
  };
  const fileService = { deleteFile: jest.fn() };
  const otpService = {
    sendOtpEmail: jest.fn().mockResolvedValue({ success: true }),
    sendOtpSms: jest.fn().mockResolvedValue({ success: true }),
    verifyOtp: jest.fn(),
  };
  const mediaService = { create: jest.fn() };
  const prisma = {
    $transaction: jest.fn(),
    media: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
    },
  };
  // The interactive form runs the callback with one client; the mock client
  // doubles as the transaction so the existing assertions still see the write.
  prisma.$transaction.mockImplementation((arg: unknown) => {
    if (typeof arg === 'function') {
      return (arg as (client: unknown) => Promise<unknown>)(prisma);
    }
    return Promise.resolve(arg);
  });
  const auditService = { record: jest.fn() };
  const service = new UserService(
    userRepo as never,
    fileService as never,
    otpService as never,
    mediaService as never,
    prisma as never,
    auditService as never,
  );
  return {
    service,
    userRepo,
    fileService,
    otpService,
    mediaService,
    prisma,
    auditService,
  };
}

/** Sign-up only collects the phone number — there is no password yet. */
function createDto(overrides: Record<string, unknown> = {}) {
  return { phonenumber: phone, ...overrides } as never;
}

/** Plain Prisma row, password hash already set. */
function userDoc(overrides: Record<string, unknown> = {}) {
  return {
    id: userId,
    phonenumber: phone,
    password: 'hashed-password',
    ...overrides,
  };
}

/**
 * The global pipe from `main.ts`, built here so the DTO boundary is exercised
 * exactly as the app applies it — `whitelist` and `forbidNonWhitelisted` are
 * what turn a blank control into a 400 in the first place. `ValidationPipe`
 * is async, so this returns a promise.
 */
function throughPipe(payload: Record<string, unknown>) {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  return pipe.transform(payload, {
    type: 'body',
    metatype: UpdateUserInfoDto,
  }) as Promise<UpdateUserInfoDto>;
}

/** What `UserService.updateUser` was asked to write. */
function writeOf(repo: { updateUser: jest.Mock }) {
  const calls = repo.updateUser.mock.calls as unknown as unknown[][];
  return calls[0][1] as Record<string, unknown>;
}

/** Prisma's unique-constraint error, as the client raises it. */
function duplicateKeyError(index: string) {
  const message = `Unique constraint failed on the fields: (${index})`;
  return Object.assign(new Error(message), {
    code: 'P2002',
    meta: { target: [index] },
  });
}

describe('UserService', () => {
  describe('create', () => {
    it('signs up a phone number nobody holds yet', async () => {
      const ctx = setup();
      const doc = userDoc();
      ctx.userRepo.findByPhone.mockResolvedValue(null);
      ctx.userRepo.create.mockResolvedValue(doc);

      const result = await ctx.service.create(createDto());

      // Duplicates are detected by phone number alone, and the check never
      // asks for a password — a signup has none to look up.
      expect(ctx.userRepo.findByPhone).toHaveBeenCalledWith(phone);
      expect(ctx.userRepo.create).toHaveBeenCalledWith(createDto());
      expect(result).toBe(doc);
    });

    it('rejects a duplicate phone without writing a second user', async () => {
      const ctx = setup();
      ctx.userRepo.findByPhone.mockResolvedValue(userDoc());

      const failure = ctx.service.create(createDto());

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('user.phone_already_exists');
      // The conflict is raised before the insert, so nothing is persisted.
      expect(ctx.userRepo.create).not.toHaveBeenCalled();
    });
  });

  describe('findByPhone', () => {
    it('pulls the password hash when the caller is authenticating', async () => {
      const ctx = setup();
      const doc = userDoc();
      ctx.userRepo.findByPhone.mockResolvedValue(doc);

      await expect(ctx.service.findByPhone(phone, true)).resolves.toBe(doc);

      expect(ctx.userRepo.findByPhone).toHaveBeenCalledWith(phone, true);
    });

    it('hides the password when the caller only needs the profile', async () => {
      const ctx = setup();
      const doc = userDoc();
      ctx.userRepo.findByPhone.mockResolvedValue(doc);

      await expect(ctx.service.findByPhone(phone, false)).resolves.toBe(doc);

      expect(ctx.userRepo.findByPhone).toHaveBeenCalledWith(phone, false);
    });

    it('reports an unknown phone as null instead of throwing', async () => {
      const ctx = setup();
      ctx.userRepo.findByPhone.mockResolvedValue(null);

      await expect(ctx.service.findByPhone(otherPhone)).resolves.toBeNull();

      // No flag means no hash: a bare lookup never pulls the secret out.
      expect(ctx.userRepo.findByPhone).toHaveBeenCalledWith(otherPhone, false);
    });
  });

  describe('findById', () => {
    it('returns the document the repository found', async () => {
      const ctx = setup();
      const doc = userDoc();
      ctx.userRepo.findById.mockResolvedValue(doc);

      await expect(ctx.service.findById(userId)).resolves.toBe(doc);

      expect(ctx.userRepo.findById).toHaveBeenCalledWith(userId, false);
    });

    it('reports an unknown id as null instead of throwing', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(null);

      await expect(ctx.service.findById(userId, true)).resolves.toBeNull();

      expect(ctx.userRepo.findById).toHaveBeenCalledWith(userId, true);
    });
  });

  describe('getUsers', () => {
    it('forwards paging arithmetic and filters to the repository', async () => {
      const { service, userRepo } = setup();
      userRepo.getUsers.mockResolvedValue({ items: [], total: 0 });
      const query = plainToInstance(ListUsersQueryDto, {
        page: '3',
        limit: '10',
        search: 'ali',
        role: 'admin',
      });

      const result = await service.getUsers(query);

      // Page 3 of 10 skips the first two pages; the controller turns
      // `{ items, total }` into `data` + `meta`.
      expect(userRepo.getUsers).toHaveBeenCalledWith({
        search: 'ali',
        role: 'admin',
        skip: 20,
        limit: 10,
      });
      expect(result).toEqual({ items: [], total: 0 });
    });
  });

  describe('deleteUser', () => {
    it('deletes owned files after the account, best-effort', async () => {
      const ctx = setup();
      ctx.userRepo.deleteUser.mockResolvedValue(undefined);
      ctx.prisma.media.findMany.mockResolvedValue([
        { path: 'uploads/media/a.jpg' },
        { path: 'uploads/logos/b.png' },
      ]);

      await ctx.service.deleteUser(userId);

      expect(ctx.userRepo.deleteUser).toHaveBeenCalledWith(userId);
      expect(ctx.fileService.deleteFile).toHaveBeenCalledWith(
        'uploads/media/a.jpg',
      );
      expect(ctx.fileService.deleteFile).toHaveBeenCalledWith(
        'uploads/logos/b.png',
      );
      // Row first, files second: the Media rows are already gone via cascade.
      const rowOrder = ctx.userRepo.deleteUser.mock.invocationCallOrder[0];
      const fileOrder = ctx.fileService.deleteFile.mock.invocationCallOrder[0];
      expect(rowOrder).toBeLessThan(fileOrder);
    });

    it('still deletes the account when a file is already gone', async () => {
      const ctx = setup();
      ctx.userRepo.deleteUser.mockResolvedValue(undefined);
      ctx.prisma.media.findMany.mockResolvedValue([
        { path: 'uploads/media/a.jpg' },
      ]);
      ctx.fileService.deleteFile.mockRejectedValueOnce(
        Object.assign(new Error('gone'), { code: 'ENOENT' }),
      );

      await expect(ctx.service.deleteUser(userId)).resolves.toBeUndefined();
      expect(ctx.userRepo.deleteUser).toHaveBeenCalledWith(userId);
    });

    it('deletes an account with no files without touching storage', async () => {
      const ctx = setup();
      ctx.userRepo.deleteUser.mockResolvedValue(undefined);
      ctx.prisma.media.findMany.mockResolvedValue([]);

      await ctx.service.deleteUser(userId);

      expect(ctx.userRepo.deleteUser).toHaveBeenCalledWith(userId);
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('updateUserInfo', () => {
    it('saves the filled-in controls of a half-completed form', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      // A multi-line form submits every control, and the ones the owner left
      // empty arrive as empty strings rather than as absent keys.
      const dto = await throughPipe({
        businessName: 'کافه رُز',
        businessType: 'cafe',
        province: '',
        city: '   ',
        instagramHandle: '',
        telegramHandle: '',
      });

      await ctx.service.updateUserInfo(userId, dto);

      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { businessType: 'cafe', businessName: 'کافه رُز' },
        ctx.prisma,
      );
      const written = writeOf(ctx.userRepo);
      // A blank control means "not provided", so it must not reach the database as a
      // key at all — otherwise the stored value depends on what was blanked.
      expect(Object.keys(written)).toEqual(['businessType', 'businessName']);
    });

    it('persists the pending-order window, including zero', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ pendingOrderTtlMinutes: 0 }),
      );

      // Zero is a value, not a blank: it disables the expiry sweep and must
      // reach the row like any other number.
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { pendingOrderTtlMinutes: 0 },
        ctx.prisma,
      );
    });

    it('coerces a multipart window string before writing it', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ pendingOrderTtlMinutes: '120' }),
      );

      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { pendingOrderTtlMinutes: 120 },
        ctx.prisma,
      );
    });

    it('persists the receipt rates, including zero', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ serviceChargeRate: 0, taxRate: '1000' }),
      );

      // Basis points (1000 = 10%). Zero is the off switch and must be
      // written.
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { serviceChargeRate: 0, taxRate: 1000 },
        ctx.prisma,
      );
    });

    it('persists the loyalty settings, including the off switches', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({
          loyaltyEnabled: 'true',
          loyaltyEarnRate: '100',
          loyaltyRedemptionValue: 0,
          loyaltyExpiryDays: '0',
        }),
      );

      // Zero is a value: a zero rate or expiry disables earning/expiry and
      // must reach the row instead of being dropped as "empty".
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        {
          loyaltyEnabled: true,
          loyaltyEarnRate: 100,
          loyaltyRedemptionValue: 0,
          loyaltyExpiryDays: 0,
        },
        ctx.prisma,
      );
    });

    it('does not ask for a verification code for a blank email', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ email }));

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ name: 'Sara', email: '' }),
      );

      // Sending a code to nobody would leave the owner waiting for an email
      // that can never arrive.
      expect(ctx.otpService.sendOtpEmail).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { name: 'Sara' },
        ctx.prisma,
      );
    });

    it('withholds a new email until its code is verified', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ email }));

      const result = await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ name: 'Sara', email: otherEmail }),
      );

      expect(ctx.otpService.sendOtpEmail).toHaveBeenCalledWith(otherEmail);
      // Only `verifyContact` writes the address, and only after the code.
      expect(writeOf(ctx.userRepo).email).toBeUndefined();
      // The service returns plain data; the controller attaches the message key.
      expect(result).toEqual({
        otpSent: { email: true, phonenumber: false },
      });
    });

    it('does not claim an OTP was sent when the transport failed', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ email }));
      ctx.otpService.sendOtpEmail.mockResolvedValue({
        success: false,
        error: { code: 'smtp_send_failed', message: 'nope' },
      });

      const result = await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ name: 'Sara', email: otherEmail }),
      );

      // The flag drives the OTP panel in the UI. Reporting `true` after a
      // failed send opens a panel whose code was never delivered, which is the
      // bug this whole path was rebuilt to remove.
      expect(result).toEqual({
        otpSent: { email: false, phonenumber: false },
      });
    });

    it('asks for a code when the phone number really changes', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      const result = await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ phonenumber: takenPhone }),
      );

      expect(ctx.otpService.sendOtpSms).toHaveBeenCalledWith(takenPhone);
      expect(writeOf(ctx.userRepo).phonenumber).toBeUndefined();
      expect(result).toEqual({
        otpSent: { email: false, phonenumber: true },
      });
    });

    it('keeps the current logo when the form sends an empty file field', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ businessName: 'کافه رُز', logo: '' }),
      );

      // Blanking the picker means "no new logo", never "delete the logo".
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { logo, businessName: 'کافه رُز' },
        ctx.prisma,
      );
    });

    it('keeps the replaced file and stores a Media id (#137)', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findFirst.mockResolvedValue(null);
      const freshId = randomUUID();
      ctx.mediaService.create.mockResolvedValue({ id: freshId });

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ logo: newLogo }),
      );

      // #137: the old file survives (DELETE /media/:id owns it now) and the
      // profile stores the fresh row id, never the path.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { logo: freshId },
        ctx.prisma,
      );
    });

    it('mints the Media row before the profile write (#137)', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findFirst.mockResolvedValue(null);
      const freshId = randomUUID();
      ctx.mediaService.create.mockResolvedValue({ id: freshId });

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ logo: newLogo }),
      );

      // The row id is what the profile stores, so the mint cannot be
      // best-effort: it runs first and the write carries its id.
      expect(ctx.mediaService.create).toHaveBeenCalledTimes(1);
      expect(ctx.mediaService.create).toHaveBeenCalledWith(userId, {
        file: newLogo,
      });
      expect(ctx.mediaService.create.mock.invocationCallOrder[0]).toBeLessThan(
        ctx.userRepo.updateUser.mock.invocationCallOrder[0],
      );
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { logo: freshId },
        ctx.prisma,
      );
    });

    it('records no Media row when the stored logo path is sent back unchanged', async () => {
      // Re-sending the current path is the documented keep-pattern, not a new
      // upload: one row per upload means no row here.
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));

      await ctx.service.updateUserInfo(userId, await throughPipe({ logo }));

      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { logo },
        ctx.prisma,
      );
      expect(ctx.mediaService.create).not.toHaveBeenCalled();
    });

    it('records no Media row when no logo is part of the update', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ businessName: 'کافه رُز' }),
      );

      expect(ctx.mediaService.create).not.toHaveBeenCalled();
    });

    it('compensates the fresh row when the profile write itself fails', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findFirst.mockResolvedValue(null);
      const freshId = randomUUID();
      ctx.mediaService.create.mockResolvedValue({ id: freshId });
      ctx.userRepo.updateUser.mockRejectedValue(new Error('connection lost'));

      await expect(
        ctx.service.updateUserInfo(
          userId,
          await throughPipe({ logo: newLogo }),
        ),
      ).rejects.toThrow('connection lost');

      // The mint ran first (its id was needed for the write), so the failure
      // removes the orphan row rather than leaving it behind.
      expect(ctx.mediaService.create).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('rejects the profile write when the Media mint fails (#137)', async () => {
      // Create-first: without the row id there is nothing to store, so the
      // failure rejects instead of saving a path the guard could never see.
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findFirst.mockResolvedValue(null);
      ctx.mediaService.create.mockRejectedValue(new Error('connection lost'));

      await expect(
        ctx.service.updateUserInfo(
          userId,
          await throughPipe({ logo: newLogo }),
        ),
      ).rejects.toThrow('connection lost');

      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
    });

    it('reports an empty profile as a client error, not a missing resource', async () => {
      const ctx = setup();

      // After the boundary normalises every blank control away, this is what a
      // form with nothing filled in arrives as: no key at all.
      const failure = ctx.service.updateUserInfo(userId, {} as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('user.no_items_updated');
      // Nothing to write, so neither the profile nor the database was touched.
      expect(ctx.userRepo.findById).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
      expect(ctx.otpService.sendOtpEmail).not.toHaveBeenCalled();
    });

    it('reports an unknown profile as missing instead of writing to nothing', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(null);

      const failure = ctx.service.updateUserInfo(
        userId,
        await throughPipe({ name: 'Sara' }),
      );

      await expect(failure).rejects.toThrow('user.user_not_found');
      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
      expect(ctx.otpService.sendOtpEmail).not.toHaveBeenCalled();
    });

    it('audits the profile edit with before/after in the same transaction', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(
        userDoc({ businessName: 'قبلی' }),
      );
      ctx.userRepo.updateUser.mockResolvedValue(
        userDoc({ businessName: 'جدید' }),
      );

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ businessName: 'جدید' }),
        'req-3',
      );

      expect(ctx.auditService.record).toHaveBeenCalledTimes(1);
      const auditArgs = ctx.auditService.record.mock.calls[0] as unknown[];
      const entry = auditArgs[0] as {
        actorId: string;
        ownerId: string;
        action: string;
        targetType: string;
        targetId: string;
        details: Record<string, unknown>;
        requestId?: string;
      };
      expect(entry).toMatchObject({
        actorId: userId,
        ownerId: userId,
        action: 'user.info_updated_successfully',
        targetType: 'user',
        targetId: userId,
        requestId: 'req-3',
      });
      expect(entry.details.before).toEqual({ businessName: 'قبلی' });
      expect(entry.details.after).toEqual({ businessName: 'جدید' });
      // The row joins the profile transaction, never the base client.
      expect(auditArgs[1]).toBe(ctx.prisma);
    });

    it('writes no audit row when the profile write fails', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockRejectedValue(new Error('connection lost'));

      await expect(
        ctx.service.updateUserInfo(
          userId,
          await throughPipe({ businessName: 'کافه رُز' }),
        ),
      ).rejects.toThrow('connection lost');

      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('surfaces a failed audit write instead of reporting success', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.auditService.record.mockRejectedValue(new Error('audit store down'));

      await expect(
        ctx.service.updateUserInfo(
          userId,
          await throughPipe({ businessName: 'کافه رُز' }),
        ),
      ).rejects.toThrow('audit store down');
    });
  });

  describe('adminUpdateUser', () => {
    it('writes contact details an administrator set without asking for a code', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      const result = await ctx.service.adminUpdateUser(
        userId,
        await throughPipe({ email: otherEmail, businessName: 'کافه رُز' }),
      );

      // An administrator is trusted with the address; the owner is not.
      expect(ctx.otpService.sendOtpEmail).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(userId, {
        email: otherEmail,
        businessName: 'کافه رُز',
      });
      // The updated profile comes back as data (never `data: null`), so the
      // admin edit form can apply it without a refetch. The mock returns the
      // same document for the re-read, so this pins the serialization (the
      // hash becomes a boolean) and the second lookup, not the new address.
      expect(result.user).toMatchObject({ password: true });
      expect(ctx.userRepo.findById).toHaveBeenCalledTimes(2);
    });

    it('refuses an address another account already holds', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockRejectedValue(duplicateKeyError('email_1'));

      const failure = ctx.service.adminUpdateUser(
        userId,
        await throughPipe({ email: otherEmail }),
      );

      // The unique index is the authority: its rejection is the client's
      // mistake, so it is a 409 with a readable message, never a raw 500.
      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('user.email_already_exists');
    });

    it('refuses a phone number another account already holds', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockRejectedValue(
        duplicateKeyError('phonenumber_1'),
      );

      const failure = ctx.service.adminUpdateUser(
        userId,
        await throughPipe({ phonenumber: takenPhone }),
      );

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('user.phone_already_exists');
    });

    it('lets a write failure that is not a duplicate surface as it was', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockRejectedValue(new Error('connection lost'));

      const failure = ctx.service.adminUpdateUser(
        userId,
        await throughPipe({ businessName: 'کافه رُز' }),
      );

      // Swallowing every error as a conflict would hide a real outage.
      await expect(failure).rejects.toThrow('connection lost');
      await expect(failure).rejects.not.toBeInstanceOf(ConflictException);
    });

    it('records the Media row against the edited account, not the admin', async () => {
      // `POST /admin/user/:id` carries the target's id in the path while the
      // logo file belongs to that restaurant — attributing the row to the
      // admin would strand it on the wrong owner.
      const ctx = setup();
      const targetId = randomUUID();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findFirst.mockResolvedValue(null);
      const freshId = randomUUID();
      ctx.mediaService.create.mockResolvedValue({ id: freshId });

      await ctx.service.adminUpdateUser(
        targetId,
        await throughPipe({ logo: newLogo }),
      );

      expect(ctx.mediaService.create).toHaveBeenCalledTimes(1);
      expect(ctx.mediaService.create).toHaveBeenCalledWith(targetId, {
        file: newLogo,
      });
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        targetId,
        expect.objectContaining({ logo: freshId }),
      );
    });

    it('records no Media row when the admin edit resends the stored logo', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));

      await ctx.service.adminUpdateUser(userId, await throughPipe({ logo }));

      expect(ctx.userRepo.updateUser).toHaveBeenCalled();
      expect(ctx.mediaService.create).not.toHaveBeenCalled();
    });

    it('compensates the fresh row when the admin write itself fails', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findFirst.mockResolvedValue(null);
      const freshId = randomUUID();
      ctx.mediaService.create.mockResolvedValue({ id: freshId });
      ctx.userRepo.updateUser.mockRejectedValue(new Error('connection lost'));

      await expect(
        ctx.service.adminUpdateUser(
          userId,
          await throughPipe({ logo: newLogo }),
        ),
      ).rejects.toThrow('connection lost');

      expect(ctx.mediaService.create).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.media.deleteMany).toHaveBeenCalledWith({
        where: { id: freshId },
      });
    });

    it('applies an admin-only toggle when no profile field changed', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockResolvedValue(userDoc({ isActive: false }));

      await ctx.service.adminUpdateUser(userId, {
        isActive: false,
      } as never);

      // The admin panel posts exactly `{ isActive }`; the user whitelist is
      // empty, but this is a real update and must not become a 400.
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(userId, {
        isActive: false,
      });
    });

    it('writes the receipt rates through the shared whitelist', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());

      await ctx.service.adminUpdateUser(
        userId,
        await throughPipe({ serviceChargeRate: '1000', taxRate: 500 }),
      );

      // One list for owner and admin: the admin settings screen writes the
      // same two columns.
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(userId, {
        serviceChargeRate: 1000,
        taxRate: 500,
      });
    });

    it('keeps the deactivation reason out of the user row', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockResolvedValue(userDoc({ isActive: false }));

      await ctx.service.adminUpdateUser(userId, {
        isActive: false,
        reason: 'abusive orders',
      } as never);

      // `reason` is audit metadata owned by AdminService: the user write
      // carries only the columns the row can store.
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(userId, {
        isActive: false,
      });
    });

    it('reports an empty body as a client error without writing', async () => {
      const ctx = setup();

      const failure = ctx.service.adminUpdateUser(userId, {} as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('user.no_items_updated');
      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
    });
  });

  describe('logo Media ids (#137)', () => {
    it('attaches the caller-owned Media id without minting a row', async () => {
      const ctx = setup();
      const mediaId = randomUUID();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findUnique.mockResolvedValue({
        id: mediaId,
        ownerId: userId,
        path: newLogo,
      });

      await ctx.service.updateUserInfo(
        userId,
        await throughPipe({ logo: mediaId }),
      );

      expect(ctx.mediaService.create).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(
        userId,
        { logo: mediaId },
        ctx.prisma,
      );
    });

    it('answers 404 for a foreign Media id and writes nothing', async () => {
      const ctx = setup();
      const foreignId = randomUUID();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo }));
      ctx.prisma.media.findUnique.mockResolvedValue({
        id: foreignId,
        ownerId: randomUUID(),
        path: newLogo,
      });

      await expect(
        ctx.service.updateUserInfo(
          userId,
          await throughPipe({ logo: foreignId }),
        ),
      ).rejects.toThrow('media.media_not_found');

      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
      expect(ctx.mediaService.create).not.toHaveBeenCalled();
    });

    it('resolves a stored id to its path on getUser', async () => {
      const ctx = setup();
      const mediaId = randomUUID();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo: mediaId }));
      ctx.prisma.media.findMany.mockResolvedValue([
        { id: mediaId, path: logo },
      ]);

      const result = await ctx.service.getUser(userId);

      expect(result.user).toMatchObject({ logo });
    });

    it('reads an orphan id as empty string, never 500', async () => {
      const ctx = setup();
      ctx.userRepo.findById.mockResolvedValue(userDoc({ logo: randomUUID() }));
      ctx.prisma.media.findMany.mockResolvedValue([]);

      const result = await ctx.service.getUser(userId);

      expect(result.user).toMatchObject({ logo: '' });
    });
  });

  describe('verifyContact', () => {
    it('stores the email once the code is verified', async () => {
      const ctx = setup();
      ctx.otpService.verifyOtp.mockResolvedValue(true);
      const doc = userDoc();
      ctx.userRepo.findById.mockResolvedValue(doc);

      const result = await ctx.service.verifyContact({
        userId,
        type: 'email',
        value: otherEmail,
        otp,
      });

      expect(ctx.otpService.verifyOtp).toHaveBeenCalledWith(otherEmail, otp);
      expect(ctx.userRepo.updateUser).toHaveBeenCalledWith(userId, {
        email: otherEmail,
      });
      // Plain data; the controller attaches `user.email_changed_successfully`.
      // The write itself is pinned by `updateUser`; here the re-read and its
      // serialization are pinned (the hash becomes a boolean).
      expect(result.user).toMatchObject({ password: true });
      expect(ctx.userRepo.findById).toHaveBeenCalledTimes(2);
    });

    it('never stores a contact the code did not verify', async () => {
      const ctx = setup();
      ctx.otpService.verifyOtp.mockResolvedValue(false);
      const doc = userDoc();
      ctx.userRepo.findById.mockResolvedValue(doc);

      const failure = ctx.service.verifyContact({
        userId,
        type: 'email',
        value: otherEmail,
        otp,
      });

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.userRepo.findById).not.toHaveBeenCalled();
      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
    });

    it('refuses a verified address another account already holds', async () => {
      const ctx = setup();
      ctx.otpService.verifyOtp.mockResolvedValue(true);
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockRejectedValue(duplicateKeyError('email'));

      const failure = ctx.service.verifyContact({
        userId,
        type: 'email',
        value: otherEmail,
        otp,
      });

      // A correct code does not make the address the owner's to take.
      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('user.email_already_exists');
    });

    it('refuses a verified phone number another account already holds', async () => {
      const ctx = setup();
      ctx.otpService.verifyOtp.mockResolvedValue(true);
      ctx.userRepo.findById.mockResolvedValue(userDoc());
      ctx.userRepo.updateUser.mockRejectedValue(
        duplicateKeyError('phonenumber'),
      );

      const failure = ctx.service.verifyContact({
        userId,
        type: 'phonenumber',
        value: takenPhone,
        otp,
      });

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('user.phone_already_exists');
    });

    it('reports an unknown account as missing instead of writing to nothing', async () => {
      const ctx = setup();
      ctx.otpService.verifyOtp.mockResolvedValue(true);
      ctx.userRepo.findById.mockResolvedValue(null);

      const failure = ctx.service.verifyContact({
        userId,
        type: 'email',
        value: otherEmail,
        otp,
      });

      await expect(failure).rejects.toThrow('user.user_not_found');
      // No document comes back, so there is no `updateOne` to assert on. What
      // matters is that the lookup was actually attempted and the call ended in
      // a throw rather than a silent write or a success response.
      expect(ctx.userRepo.findById).toHaveBeenCalledWith(userId);
      expect(ctx.userRepo.updateUser).not.toHaveBeenCalled();
    });
  });
});

describe('UpdateUserInfoDto', () => {
  // The blank-control rule lives in the DTO, but it is only observable through
  // the pipe the app really runs and the write it feeds, so both halves are
  // asserted here: a blank control must neither fail validation nor reach the database.
  it('treats a blank control as not provided instead of failing validation', async () => {
    const dto = await throughPipe({
      name: 'Sara',
      email: '   ',
      businessType: '',
      province: '',
      city: '',
      fullAddress: '',
      businessName: '',
      instagramHandle: '',
      telegramHandle: '',
      business_license_number: '',
      tax_id: '',
    });

    // `@IsOptional` skips validation only for null/undefined, so a blank
    // string has to be gone before the validators see it.
    expect(dto.name).toBe('Sara');
    expect(dto.email).toBeUndefined();
    expect(dto.businessType).toBeUndefined();
    expect(dto.province).toBeUndefined();
    expect(dto.city).toBeUndefined();
    expect(dto.fullAddress).toBeUndefined();
    expect(dto.businessName).toBeUndefined();
    expect(dto.instagramHandle).toBeUndefined();
    expect(dto.telegramHandle).toBeUndefined();
    expect(dto.business_license_number).toBeUndefined();
    expect(dto.tax_id).toBeUndefined();
  });

  it('still refuses a value that is present but wrong', async () => {
    await expect(throughPipe({ businessType: 'pizza_shop' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(throughPipe({ email: 'not-an-address' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      throughPipe({ ordering_methods: ['carrier_pigeon'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps zero, which is a capacity and not a blank', async () => {
    const dto = await throughPipe({ seatingCapacity: 0, businessType: '' });

    // `@Type(() => Number)` runs before `@Transform`, so a blank string here
    // becomes `0` rather than absent — `0` is a real capacity and must stay.
    expect(dto.seatingCapacity).toBe(0);
    expect(dto.businessType).toBeUndefined();
  });
});

describe('blankStringToAbsent', () => {
  it('treats a blank string as no value at all', () => {
    expect(blankStringToAbsent({ value: '' })).toBeUndefined();
    expect(blankStringToAbsent({ value: '   ' })).toBeUndefined();
    expect(blankStringToAbsent({ value: '\n\t ' })).toBeUndefined();
  });

  it('keeps a string that carries content, padding included', () => {
    // No silent trimming: the schema trims what it stores, and the boundary
    // only answers one question — is anything left?
    expect(blankStringToAbsent({ value: 'cafe' })).toBe('cafe');
    expect(blankStringToAbsent({ value: '  کافه  ' })).toBe('  کافه  ');
  });

  it('never mistakes a value for a blank', () => {
    expect(blankStringToAbsent({ value: 0 })).toBe(0);
    expect(blankStringToAbsent({ value: false })).toBe(false);
    expect(blankStringToAbsent({ value: [] })).toEqual([]);
    expect(blankStringToAbsent({ value: null })).toBeNull();
    expect(blankStringToAbsent({ value: undefined })).toBeUndefined();
  });
});
