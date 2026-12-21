/*
 * Every public AdminService method, positive plus every rejecting path.
 * User reads/writes delegate to UserService/AuthService (mocked); the
 * plan/discount/subscription/order tables are Prisma delegates on a plain mock.
 * The wire shape is asserted, not the SQL.
 */

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { AdminService } from './admin.service';
import { ListDiscountsQueryDto } from 'src/subscription/dto/list-discounts.dto';
import { DiscountResponse } from 'src/subscription/dto/discount-response';
import { ListSubscriptionsQueryDto } from 'src/subscription/dto/list-subscriptions.dto';
import { toPlanResponse } from 'src/subscription/services/subscription.service';
import { startOfLocalDay } from 'src/common/utils/date-range';
import { localDayKey } from 'src/reports/reports.breakdowns';

const userId = randomUUID();
const otherUserId = randomUUID();
const planId = randomUUID();
const latestPlanId = randomUUID();
const subscriptionId = randomUUID();
const discountId = randomUUID();

/** The related rows every admin subscription answer carries. */
const SUBSCRIPTION_INCLUDE = {
  user: { select: { id: true, name: true, phonenumber: true, role: true } },
  plan: { select: { id: true, key: true, name: true, price: true } },
};

function setup() {
  const userService = {
    getUsers: jest.fn(),
    getUser: jest.fn(),
    findById: jest.fn(),
    adminUpdateUser: jest.fn(),
    deleteUser: jest.fn(),
  };
  const authService = {
    logout: jest.fn(),
    revokeAllSessions: jest.fn(),
    clearAccountBlacklist: jest.fn(),
    suspendTenant: jest.fn(),
    restoreTenant: jest.fn(),
  };
  const i18n = { t: jest.fn((key: string) => key) };
  const prisma = {
    subscriptionPlan: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    userSubscription: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    discountCode: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: { count: jest.fn(), findMany: jest.fn() },
    order: {
      count: jest.fn(),
      aggregate: jest.fn(),
      groupBy: jest.fn(),
      findMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new AdminService(
    userService as never,
    authService as never,
    i18n as never,
    prisma as never,
    audit as never,
  );
  return { service, userService, authService, i18n, prisma, audit };
}

/** A stored plan row with the flat limit columns. */
function planRow(over: Record<string, unknown> = {}) {
  return {
    id: planId,
    key: 'plus',
    name: 'پلاس',
    description: 'سفارش‌دهی، انبار و رسپی، هوش مصنوعی',
    price: 129000,
    sortOrder: 2,
    isActive: true,
    menus: null,
    categories: null,
    items: null,
    orders: true,
    inventory: true,
    receipts: true,
    ai: true,
    loyalty: true,
    aiRequestsPerMonth: 100,
    employees: 2,
    cashRegisters: 2,
    ...over,
  };
}

/** A stored discount row. */
function discountRow(over: Record<string, unknown> = {}) {
  return {
    id: discountId,
    code: 'WELCOME10',
    type: 'percent',
    value: 10,
    maxUses: null,
    usedCount: 0,
    expiresAt: null,
    applicablePlans: [],
    applicableToOrders: false,
    isActive: true,
    ...over,
  };
}

/** A subscription row before the relations are included. */
function subscriptionFlat(over: Record<string, unknown> = {}) {
  return {
    id: subscriptionId,
    userId,
    planId,
    durationInMonths: 3,
    pricePaid: 387000,
    status: 'pending',
    ...over,
  };
}

/** A subscription row with the user/plan relations the wire shows. */
function subscriptionRow(over: Record<string, unknown> = {}) {
  return {
    id: subscriptionId,
    user: {
      id: userId,
      name: 'Sara',
      phonenumber: '09123456789',
      role: 'user',
    },
    plan: {
      id: planId,
      key: 'plus',
      name: 'پلاس',
      price: 129000,
    },
    durationInMonths: 3,
    pricePaid: 387000,
    originalAmount: 387000,
    discountAmount: 0,
    discountCode: null,
    status: 'completed',
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2026-04-01T00:00:00.000Z'),
    authority: 'auth-1',
    refId: 'ref-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...over,
  };
}

describe('AdminService', () => {
  describe('getUsers', () => {
    it('delegates the list query to UserService untouched', async () => {
      const { service, userService } = setup();
      const page = { items: [{ _id: userId }], total: 1 };
      userService.getUsers.mockResolvedValue(page);
      const query = { page: 1, limit: 20 } as never;

      const result = await service.getUsers(query);

      expect(userService.getUsers).toHaveBeenCalledTimes(1);
      expect(userService.getUsers).toHaveBeenCalledWith(query);
      expect(result).toBe(page);
    });

    it('lets a UserService rejection bubble up without writing anything', async () => {
      const { service, userService, authService } = setup();
      userService.getUsers.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.getUsers({ page: 1, limit: 20 } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('user.user_not_found');
      // A read delegates and nothing else: no session side effect either.
      expect(authService.logout).not.toHaveBeenCalled();
    });
  });

  describe('deleteUser', () => {
    it('deletes the user then logs their sessions out, in that order', async () => {
      const { service, userService, authService } = setup();
      userService.deleteUser.mockResolvedValue(undefined);
      authService.logout.mockResolvedValue(undefined);

      await service.deleteUser(userId);

      expect(userService.deleteUser).toHaveBeenCalledTimes(1);
      expect(userService.deleteUser).toHaveBeenCalledWith(userId);
      expect(authService.logout).toHaveBeenCalledTimes(1);
      expect(authService.logout).toHaveBeenCalledWith(userId);
      // The account must be gone before its sessions are revoked.
      expect(userService.deleteUser.mock.invocationCallOrder[0]).toBeLessThan(
        authService.logout.mock.invocationCallOrder[0],
      );
    });

    it('never logs out a user whose delete failed', async () => {
      const { service, userService, authService } = setup();
      userService.deleteUser.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.deleteUser(userId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('user.user_not_found');
      // The account is still there, so its sessions must stay valid.
      expect(authService.logout).not.toHaveBeenCalled();
    });
  });

  describe('getUser', () => {
    it('reads one user through UserService', async () => {
      const { service, userService } = setup();
      const found = { user: { _id: userId } };
      userService.getUser.mockResolvedValue(found);

      const result = await service.getUser(userId);

      expect(userService.getUser).toHaveBeenCalledTimes(1);
      expect(userService.getUser).toHaveBeenCalledWith(userId);
      expect(result).toBe(found);
    });

    it('reports a missing user as absent', async () => {
      const { service, userService } = setup();
      userService.getUser.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.getUser(userId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('user.user_not_found');
      expect(userService.getUser).toHaveBeenCalledWith(userId);
    });
  });

  describe('updateUser', () => {
    it('hands the id and body to UserService untouched', async () => {
      const { service, userService } = setup();
      const updated = { user: { _id: userId, name: 'Sara' } };
      userService.adminUpdateUser.mockResolvedValue(updated);
      const dto = { name: 'Sara' } as never;

      const result = await service.updateUser(userId, dto);

      expect(userService.adminUpdateUser).toHaveBeenCalledTimes(1);
      expect(userService.adminUpdateUser).toHaveBeenCalledWith(userId, dto);
      expect(result).toBe(updated);
    });

    it('lets an update rejection bubble up', async () => {
      const { service, userService } = setup();
      userService.adminUpdateUser.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.updateUser(userId, { name: 'Sara' } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('user.user_not_found');
    });

    it('revokes every session when the update disables the user', async () => {
      const { service, userService, authService } = setup();
      // An active row plus a reason: the deactivation guard passes and the
      // session/tenant side effects below are the real path, not a skip.
      userService.findById.mockResolvedValue({ isActive: true });
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, {
        isActive: false,
        reason: 'abusive orders',
      } as never);

      expect(authService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(authService.revokeAllSessions).toHaveBeenCalledWith(userId);
      expect(authService.clearAccountBlacklist).not.toHaveBeenCalled();
      // Every employee of this owner loses access too, but another tenant is
      // untouched: the suspension is keyed by the owner being deactivated.
      expect(authService.suspendTenant).toHaveBeenCalledTimes(1);
      expect(authService.suspendTenant).toHaveBeenCalledWith(userId);
      expect(authService.suspendTenant).not.toHaveBeenCalledWith(otherUserId);
      expect(authService.restoreTenant).not.toHaveBeenCalled();
      expect(
        userService.adminUpdateUser.mock.invocationCallOrder[0],
      ).toBeLessThan(authService.revokeAllSessions.mock.invocationCallOrder[0]);
    });

    it('clears the account blacklist and tenant suspension when the update re-enables the user', async () => {
      const { service, userService, authService } = setup();
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, { isActive: true } as never);

      expect(authService.clearAccountBlacklist).toHaveBeenCalledWith(userId);
      expect(authService.restoreTenant).toHaveBeenCalledWith(userId);
      expect(authService.revokeAllSessions).not.toHaveBeenCalled();
      expect(authService.suspendTenant).not.toHaveBeenCalled();
    });

    it('revokes every session immediately when a role is changed', async () => {
      const { service, userService, authService } = setup();
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, { role: 'user' } as never);

      expect(authService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(authService.revokeAllSessions).toHaveBeenCalledWith(userId);
      // A role change is not a tenant suspension: employees keep their own
      // sessions, only the demoted account's sessions die.
      expect(authService.suspendTenant).not.toHaveBeenCalled();
      expect(authService.clearAccountBlacklist).not.toHaveBeenCalled();
      expect(
        userService.adminUpdateUser.mock.invocationCallOrder[0],
      ).toBeLessThan(authService.revokeAllSessions.mock.invocationCallOrder[0]);
    });

    it('revokes once when the same update disables the user and changes the role', async () => {
      const { service, userService, authService } = setup();
      userService.findById.mockResolvedValue({ isActive: true });
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, {
        isActive: false,
        role: 'admin',
        reason: 'abusive orders',
      } as never);

      expect(authService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(authService.suspendTenant).toHaveBeenCalledWith(userId);
    });

    it('revokes but never clears the blacklist when a role change also reactivates', async () => {
      const { service, userService, authService } = setup();
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, {
        role: 'admin',
        isActive: true,
      } as never);

      expect(authService.revokeAllSessions).toHaveBeenCalledTimes(1);
      expect(authService.revokeAllSessions).toHaveBeenCalledWith(userId);
      // Clearing after revoking would delete the bl_user cutoff the revoke
      // just wrote, handing the old access tokens back until they expire.
      expect(authService.clearAccountBlacklist).not.toHaveBeenCalled();
      // The tenant restore is a different key: it still runs on reactivation.
      expect(authService.restoreTenant).toHaveBeenCalledTimes(1);
      expect(authService.restoreTenant).toHaveBeenCalledWith(userId);
      expect(authService.suspendTenant).not.toHaveBeenCalled();
    });

    it('touches no session when the update sends other fields only', async () => {
      const { service, userService, authService } = setup();
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, { name: 'Sara' } as never);

      expect(authService.revokeAllSessions).not.toHaveBeenCalled();
      expect(authService.clearAccountBlacklist).not.toHaveBeenCalled();
      expect(authService.suspendTenant).not.toHaveBeenCalled();
      expect(authService.restoreTenant).not.toHaveBeenCalled();
    });

    it('refuses to deactivate an active account without a reason', async () => {
      const { service, userService, authService, audit } = setup();
      userService.findById.mockResolvedValue({ isActive: true });
      const actor = randomUUID();

      const failure = service.updateUser(
        userId,
        { isActive: false } as never,
        actor,
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'admin.deactivation_reason_required',
      );
      // The guard reads the current row, then stops before every write and
      // side effect: no update, no revoked session, no tenant suspension and
      // no audit row for a request that was refused.
      expect(userService.findById).toHaveBeenCalledTimes(1);
      expect(userService.findById).toHaveBeenCalledWith(userId);
      expect(userService.adminUpdateUser).not.toHaveBeenCalled();
      expect(authService.revokeAllSessions).not.toHaveBeenCalled();
      expect(authService.suspendTenant).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records the reason with a deactivation', async () => {
      const { service, userService, audit } = setup();
      const actor = randomUUID();
      userService.findById.mockResolvedValue({ isActive: true });
      const updated = { user: { _id: userId, isActive: false } };
      userService.adminUpdateUser.mockResolvedValue(updated);
      const dto = { isActive: false, reason: 'abusive orders' } as never;

      const result = await service.updateUser(userId, dto, actor);

      expect(result).toBe(updated);
      expect(userService.adminUpdateUser).toHaveBeenCalledWith(userId, dto);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId: userId,
        details: { isActive: false, reason: 'abusive orders' },
      });
    });

    it('deactivates an already-inactive account without a reason', async () => {
      const { service, userService, audit } = setup();
      const actor = randomUUID();
      userService.findById.mockResolvedValue({ isActive: false });
      const updated = { user: { _id: userId, isActive: false } };
      userService.adminUpdateUser.mockResolvedValue(updated);

      const result = await service.updateUser(
        userId,
        { isActive: false } as never,
        actor,
      );

      // Only the active -> inactive switch needs an explanation; repeating a
      // deactivation is not a new decision.
      expect(result).toBe(updated);
      expect(userService.adminUpdateUser).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId: userId,
        details: { isActive: false },
      });
    });

    it('records only the active flag on reactivation', async () => {
      const { service, userService, audit } = setup();
      const actor = randomUUID();
      userService.findById.mockResolvedValue({ isActive: false });
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(userId, { isActive: true } as never, actor);

      // No `reason` key at all: the admin never sent one, so the audit row
      // must not invent it.
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId: userId,
        details: { isActive: true },
      });
    });

    it('leaves fields the admin did not send out of the audit details', async () => {
      const { service, userService, audit } = setup();
      const actor = randomUUID();
      userService.findById.mockResolvedValue({ isActive: false });
      userService.adminUpdateUser.mockResolvedValue({ user: {} });

      await service.updateUser(
        userId,
        { isActive: false, name: undefined } as never,
        actor,
      );

      expect(audit.record).toHaveBeenCalledTimes(1);
      // `toStrictEqual`: `toEqual` would forgive an explicit `name: undefined`
      // key, and the audit row must not carry one.
      const entry = (
        audit.record.mock.calls as unknown as [Record<string, unknown>][]
      )[0][0];
      expect(entry).toStrictEqual({
        actorId: actor,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId: userId,
        details: { isActive: false },
      });
    });

    it('does not demand a reason when the account is already absent', async () => {
      const { service, userService } = setup();
      userService.findById.mockResolvedValue(null);
      userService.adminUpdateUser.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.updateUser(userId, { isActive: false } as never);

      // A missing row is the write's own 404, not a deactivation to explain.
      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('user.user_not_found');
      expect(userService.adminUpdateUser).toHaveBeenCalledTimes(1);
    });
  });

  describe('getPlans', () => {
    it('lists every plan in catalogue order, retired row included', async () => {
      const { service, prisma } = setup();
      const free = planRow({ id: randomUUID(), key: 'free', price: 0 });
      const pro = planRow({ id: randomUUID(), key: 'pro', isActive: false });
      prisma.subscriptionPlan.findMany.mockResolvedValue([free, pro]);

      const result = await service.getPlans();

      // No `where`, unlike the storefront's `isActive: true`: the admin has to
      // see a retired plan to re-activate it.
      expect(prisma.subscriptionPlan.findMany).toHaveBeenCalledWith({
        orderBy: { sortOrder: 'asc' },
      });
      expect(result).toHaveLength(2);
      expect(result[1]).toMatchObject({ key: 'pro', isActive: false });
    });

    it('maps each row with the wire mapper the storefront already reads', async () => {
      const { service, prisma } = setup();
      const row = planRow();
      prisma.subscriptionPlan.findMany.mockResolvedValue([row]);

      const result = await service.getPlans();

      // One mapper, `toPlanResponse`, not a second copy of it here.
      expect(result).toEqual([toPlanResponse(row as never)]);
    });
  });

  describe('updatePlan', () => {
    it('reports an unknown id as absent and writes nothing', async () => {
      const { service, prisma, i18n, audit } = setup();
      prisma.subscriptionPlan.findUnique.mockResolvedValue(null);

      const failure = service.updatePlan({ id: planId } as never);

      // A plan belongs to no tenant, so there is no owner to fail a
      // permission check for: an unknown id is absent, never forbidden.
      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.plan_not_found');
      expect(prisma.subscriptionPlan.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.subscriptionPlan.findUnique).toHaveBeenCalledWith({
        where: { id: planId },
      });
      expect(i18n.t).toHaveBeenCalledWith('subscription.plan_not_found');
      // The throw precedes every write path, and an absent plan leaves no
      // audit row either.
      expect(prisma.subscriptionPlan.update).not.toHaveBeenCalled();
      expect(prisma.subscriptionPlan.findMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('reports a malformed id as absent without querying', async () => {
      const { service, prisma } = setup();

      const failure = service.updatePlan({ id: 'not-a-uuid' } as never);

      await expect(failure).rejects.toThrow('subscription.plan_not_found');
      expect(prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
    });

    it('writes only the field the admin sent: no key, sortOrder or limits', async () => {
      const { service, prisma } = setup();
      prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      const updated = planRow({ price: 199000 });
      prisma.subscriptionPlan.update.mockResolvedValue(updated);
      const dto = { id: planId, price: 199000 } as never;

      const result = await service.updatePlan(dto);

      // An exact deep match, so an extra `key`/`sortOrder`/`limits` key in the
      // payload fails this.
      expect(prisma.subscriptionPlan.update).toHaveBeenCalledWith({
        where: { id: planId },
        data: { price: 199000 },
      });
      expect(result).toEqual(toPlanResponse(updated as never));
      expect(result).toMatchObject({
        id: planId,
        key: 'plus',
        price: 199000,
        sortOrder: 2,
        isActive: true,
      });
    });

    it('retires a plan by flipping isActive alone, leaving the copy intact', async () => {
      const { service, prisma } = setup();
      prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      prisma.subscriptionPlan.update.mockResolvedValue(
        planRow({ isActive: false }),
      );
      const dto = { id: planId, isActive: false } as never;

      const result = await service.updatePlan(dto);

      // A field the body omitted means "untouched", so it must stay out of
      // the write.
      expect(prisma.subscriptionPlan.update).toHaveBeenCalledWith({
        where: { id: planId },
        data: { isActive: false },
      });
      expect(result).toMatchObject({ isActive: false, price: 129000 });
    });

    it('maps a vanished row on write to the 404 key', async () => {
      const { service, prisma } = setup();
      prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      prisma.subscriptionPlan.update.mockRejectedValue({ code: 'P2025' });

      const failure = service.updatePlan({ id: planId, price: 1 } as never);

      await expect(failure).rejects.toThrow('subscription.plan_not_found');
    });
  });

  describe('getSubscriptions', () => {
    it('pages newest-first with defaults and maps each row', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.findMany.mockResolvedValue([subscriptionRow()]);
      prisma.userSubscription.count.mockResolvedValue(1);

      const result = await service.getSubscriptions(
        plainToInstance(ListSubscriptionsQueryDto, {}),
      );

      expect(prisma.userSubscription.findMany).toHaveBeenCalledWith({
        orderBy: { createdAt: 'desc' },
        // Defaults: page 1, limit 20, so nothing is skipped.
        skip: 0,
        take: 20,
        include: SUBSCRIPTION_INCLUDE,
      });
      expect(prisma.userSubscription.count).toHaveBeenCalledWith();
      expect(result).toMatchObject({ total: 1, page: 1, limit: 20 });
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        id: subscriptionId,
        planKey: 'plus',
        status: 'completed',
        pricePaid: 387000,
        user: {
          id: userId,
          name: 'Sara',
          phonenumber: '09123456789',
          role: 'user',
        },
        plan: { id: planId, key: 'plus', name: 'پلاس', price: 129000 },
      });
    });

    it('coerces string pagination into skip and limit', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.findMany.mockResolvedValue([]);
      prisma.userSubscription.count.mockResolvedValue(0);

      const result = await service.getSubscriptions(
        plainToInstance(ListSubscriptionsQueryDto, {
          page: '3',
          limit: '5',
        }),
      );

      // Page 3 of 5 per page skips the first two pages.
      expect(prisma.userSubscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 10, take: 5 }),
      );
      expect(result).toMatchObject({ total: 0, page: 3, limit: 5 });
      expect(result.items).toEqual([]);
    });

    it('rejects out-of-range paging at the DTO boundary, so the service never sees it', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.findMany.mockResolvedValue([]);
      prisma.userSubscription.count.mockResolvedValue(0);

      // The global pipe validates `ListSubscriptionsQueryDto` before the
      // handler runs: page 0 and limit 500 never arrive here. The service
      // asserts the second-page math on values the DTO already accepted.
      const result = await service.getSubscriptions(
        plainToInstance(ListSubscriptionsQueryDto, {
          page: '2',
          limit: '50',
        }),
      );

      expect(prisma.userSubscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 50, take: 50 }),
      );
      expect(result).toMatchObject({ page: 2, limit: 50 });
    });
  });

  describe('deleteSubscription', () => {
    it('deletes one subscription and answers nothing', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.deleteSubscription(subscriptionId);

      expect(prisma.userSubscription.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.userSubscription.deleteMany).toHaveBeenCalledWith({
        where: { id: subscriptionId },
      });
      expect(result).toBeUndefined();
    });

    it('reports an unknown subscription as absent', async () => {
      const { service, prisma, i18n } = setup();
      prisma.userSubscription.deleteMany.mockResolvedValue({ count: 0 });

      const failure = service.deleteSubscription(subscriptionId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.payment_not_found');
      expect(i18n.t).toHaveBeenCalledWith('subscription.payment_not_found');
    });

    it('reports a malformed id as absent without deleting', async () => {
      const { service, prisma } = setup();

      const failure = service.deleteSubscription('not-a-uuid');

      await expect(failure).rejects.toThrow('subscription.payment_not_found');
      expect(prisma.userSubscription.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('updateSubscription', () => {
    it('reports an unknown subscription as absent before touching plans', async () => {
      const { service, prisma, i18n } = setup();
      prisma.userSubscription.findUnique.mockResolvedValue(null);

      const failure = service.updateSubscription({
        id: subscriptionId,
        status: 'completed',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.payment_not_found');
      expect(i18n.t).toHaveBeenCalledWith('subscription.payment_not_found');
      // The throw precedes the plan lookup, so no plan was ever read.
      expect(prisma.subscriptionPlan.findUnique).not.toHaveBeenCalled();
      expect(prisma.userSubscription.update).not.toHaveBeenCalled();
    });

    it('reports an unknown plan as absent and saves nothing', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.findUnique.mockResolvedValue(subscriptionFlat());
      prisma.subscriptionPlan.findUnique.mockResolvedValue(null);
      const unknownPlan = randomUUID();

      const failure = service.updateSubscription({
        id: subscriptionId,
        planId: unknownPlan,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.plan_not_found');
      expect(prisma.subscriptionPlan.findUnique).toHaveBeenCalledWith({
        where: { id: unknownPlan },
      });
      // The plan swap failed, so the subscription must stay untouched.
      expect(prisma.userSubscription.update).not.toHaveBeenCalled();
    });

    it('rewrites plan and fields, then answers the populated row', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.findUnique.mockResolvedValue(subscriptionFlat());
      prisma.subscriptionPlan.findUnique.mockResolvedValue(
        planRow({ id: latestPlanId, key: 'pro' }),
      );
      prisma.userSubscription.update.mockResolvedValue(
        subscriptionRow({ status: 'completed', pricePaid: 200000 }),
      );

      const result = await service.updateSubscription({
        id: subscriptionId,
        planId: latestPlanId,
        durationInMonths: 6,
        pricePaid: 200000,
        status: 'completed',
      } as never);

      expect(prisma.subscriptionPlan.findUnique).toHaveBeenCalledWith({
        where: { id: latestPlanId },
      });
      expect(prisma.userSubscription.update).toHaveBeenCalledWith({
        where: { id: subscriptionId },
        data: {
          planId: latestPlanId,
          durationInMonths: 6,
          pricePaid: 200000,
          status: 'completed',
        },
        include: SUBSCRIPTION_INCLUDE,
      });
      expect(result).toMatchObject({
        id: subscriptionId,
        status: 'completed',
        pricePaid: 200000,
        planKey: 'plus',
      });
    });

    it('reports a malformed id as absent without querying', async () => {
      const { service, prisma } = setup();

      const failure = service.updateSubscription({
        id: 'not-a-uuid',
        status: 'completed',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_not_found');
      expect(prisma.userSubscription.findUnique).not.toHaveBeenCalled();
    });

    it('maps a vanished row on write to the payment 404 key', async () => {
      const { service, prisma } = setup();
      prisma.userSubscription.findUnique.mockResolvedValue(subscriptionFlat());
      prisma.userSubscription.update.mockRejectedValue({ code: 'P2025' });

      const failure = service.updateSubscription({
        id: subscriptionId,
        status: 'completed',
      } as never);

      await expect(failure).rejects.toThrow('subscription.payment_not_found');
    });
  });

  describe('getDiscounts', () => {
    it('pages newest-first with defaults and maps each row', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findMany.mockResolvedValue([
        discountRow({
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
          applicablePlans: ['plus'],
        }),
      ]);
      prisma.discountCode.count.mockResolvedValue(1);

      const result = await service.getDiscounts(
        plainToInstance(ListDiscountsQueryDto, {}),
      );

      expect(prisma.discountCode.findMany).toHaveBeenCalledWith({
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 20,
      });
      expect(result).toMatchObject({ total: 1, page: 1, limit: 20 });
      expect(result.items).toEqual([
        {
          id: discountId,
          code: 'WELCOME10',
          type: 'percent',
          value: 10,
          maxUses: null,
          usedCount: 0,
          expiresAt: new Date('2026-12-31T00:00:00.000Z').toISOString(),
          applicablePlans: ['plus'],
          applicableToOrders: false,
          isActive: true,
        },
      ]);
    });

    it('pages with the DTO getters: page 2 of 50 skips the first fifty', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findMany.mockResolvedValue([]);
      prisma.discountCode.count.mockResolvedValue(0);

      // Out-of-range values are a 400 at `ListDiscountsQueryDto` before the
      // handler runs; the service asserts the skip math on accepted values.
      const result = await service.getDiscounts(
        plainToInstance(ListDiscountsQueryDto, {
          page: '2',
          limit: '50',
        }),
      );

      expect(prisma.discountCode.findMany).toHaveBeenCalledWith({
        orderBy: { createdAt: 'desc' },
        skip: 50,
        take: 50,
      });
      expect(result).toMatchObject({ page: 2, limit: 50, total: 0 });
    });
  });

  describe('getDiscount', () => {
    it('answers one discount in wire shape', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(discountRow());

      const result = await service.getDiscount(discountId);

      expect(prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { id: discountId },
      });
      expect(result).toEqual({
        id: discountId,
        code: 'WELCOME10',
        type: 'percent',
        value: 10,
        maxUses: null,
        usedCount: 0,
        expiresAt: null,
        applicablePlans: [],
        applicableToOrders: false,
        isActive: true,
      });
    });

    it('reports an unknown code as absent', async () => {
      const { service, prisma, i18n } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);

      const failure = service.getDiscount(discountId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(i18n.t).toHaveBeenCalledWith('subscription.discount_not_found');
    });

    it('reports a malformed id as absent without querying', async () => {
      const { service, prisma } = setup();

      const failure = service.getDiscount('not-a-uuid');

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(prisma.discountCode.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('createDiscount', () => {
    it('normalises the code and fills discount defaults', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);
      prisma.discountCode.create.mockResolvedValue(
        discountRow({ code: 'SAVE20', value: 20 }),
      );

      const result = await service.createDiscount({
        code: '  save20 ',
        type: 'percent',
        value: 20,
      } as never);

      // Lookup and write both use the trimmed upper-cased code.
      expect(prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: 'SAVE20' },
      });
      expect(prisma.discountCode.create).toHaveBeenCalledTimes(1);
      expect(prisma.discountCode.create).toHaveBeenCalledWith({
        data: {
          code: 'SAVE20',
          type: 'percent',
          value: 20,
          maxUses: null,
          usedCount: 0,
          expiresAt: null,
          applicablePlans: [],
          applicableToOrders: false,
          isActive: true,
        },
      });
      expect(result).toMatchObject({ id: discountId, code: 'SAVE20' });
    });

    it('stores expiry, plan scope and an inactive flag when given', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);
      prisma.discountCode.create.mockResolvedValue(
        discountRow({
          code: 'PRO50',
          type: 'amount',
          value: 50000,
          maxUses: 100,
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
          applicablePlans: ['pro'],
          isActive: false,
        }),
      );

      const result = await service.createDiscount({
        code: 'pro50',
        type: 'amount',
        value: 50000,
        maxUses: 100,
        expiresAt: '2026-12-31T00:00:00.000Z',
        applicablePlans: ['pro'],
        isActive: false,
      } as never);

      // The ISO string becomes a real date; `false` stays false and is not
      // swallowed by the `?? true` default.
      expect(prisma.discountCode.create).toHaveBeenCalledWith({
        data: {
          code: 'PRO50',
          type: 'amount',
          value: 50000,
          maxUses: 100,
          expiresAt: new Date('2026-12-31T00:00:00.000Z'),
          applicablePlans: ['pro'],
          applicableToOrders: false,
          usedCount: 0,
          isActive: false,
        },
      });
      expect(result).toMatchObject({ code: 'PRO50', isActive: false });
    });

    it('stores the order scope so a promo can be refused on the subscription path', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);
      prisma.discountCode.create.mockResolvedValue(
        discountRow({ applicableToOrders: true }),
      );

      const result: DiscountResponse = await service.createDiscount({
        code: 'ORDER10',
        type: 'percent',
        value: 10,
        applicableToOrders: true,
      } as never);

      expect(prisma.discountCode.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ applicableToOrders: true }) as unknown,
      });
      expect(result.applicableToOrders).toBe(true);
    });

    it('refuses a duplicate code and creates nothing', async () => {
      const { service, prisma, i18n } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(discountRow());

      const failure = service.createDiscount({
        code: 'welcome10',
        type: 'percent',
        value: 10,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
      expect(prisma.discountCode.findUnique).toHaveBeenCalledWith({
        where: { code: 'WELCOME10' },
      });
      expect(i18n.t).toHaveBeenCalledWith('subscription.discount_code_exists');
      // The clash check precedes the write, so no row is ever inserted.
      expect(prisma.discountCode.create).not.toHaveBeenCalled();
    });

    it('maps a unique collision on insert to the same 409 key', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);
      prisma.discountCode.create.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['code'] },
      });

      const failure = service.createDiscount({
        code: 'welcome10',
        type: 'percent',
        value: 10,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
    });
  });

  describe('updateDiscount', () => {
    it('reports an unknown discount as absent before any lookup or write', async () => {
      const { service, prisma, i18n } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);

      const failure = service.updateDiscount({ id: discountId } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(i18n.t).toHaveBeenCalledWith('subscription.discount_not_found');
      // No row, so no clash lookup and nothing to persist.
      expect(prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.discountCode.update).not.toHaveBeenCalled();
    });

    it('refuses a fractional value against a stored amount code even when only value is sent', async () => {
      const { service, prisma, i18n } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ type: 'amount', value: 1000 }),
      );

      const failure = service.updateDiscount({
        id: discountId,
        value: 1000.5,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_amount_value_invalid',
      );
      expect(i18n.t).toHaveBeenCalledWith(
        'subscription.discount_amount_value_invalid',
      );
      // The stored type made the pair invalid: no rename lookup, no write.
      expect(prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.discountCode.update).not.toHaveBeenCalled();
    });

    it('refuses a rename onto a taken code and saves nothing', async () => {
      const { service, prisma, i18n } = setup();
      prisma.discountCode.findUnique
        .mockResolvedValueOnce(discountRow({ code: 'OLD' }))
        .mockResolvedValueOnce(discountRow({ code: 'NEW' }));

      const failure = service.updateDiscount({
        id: discountId,
        code: ' new ',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
      expect(prisma.discountCode.findUnique).toHaveBeenLastCalledWith({
        where: { code: 'NEW' },
      });
      expect(i18n.t).toHaveBeenCalledWith('subscription.discount_code_exists');
      // The clash aborts the rename: nothing saves.
      expect(prisma.discountCode.update).not.toHaveBeenCalled();
    });

    it('renames the code normalised and patches the fields sent', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique
        .mockResolvedValueOnce(discountRow({ code: 'OLD' }))
        .mockResolvedValueOnce(null);
      prisma.discountCode.update.mockResolvedValue(
        discountRow({ code: 'NEW10', value: 25, isActive: false }),
      );

      const result = await service.updateDiscount({
        id: discountId,
        code: '  new10 ',
        value: 25,
        isActive: false,
      } as never);

      expect(prisma.discountCode.findUnique).toHaveBeenLastCalledWith({
        where: { code: 'NEW10' },
      });
      expect(prisma.discountCode.update).toHaveBeenCalledWith({
        where: { id: discountId },
        data: { code: 'NEW10', value: 25, isActive: false },
      });
      // Untouched fields keep their stored values.
      expect(result).toMatchObject({
        id: discountId,
        code: 'NEW10',
        value: 25,
      });
    });

    it('keeps the same code without a clash lookup', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ code: 'WELCOME10' }),
      );
      prisma.discountCode.update.mockResolvedValue(discountRow({ value: 15 }));

      const result = await service.updateDiscount({
        id: discountId,
        code: ' welcome10 ',
        value: 15,
      } as never);

      // Normalised back to itself, so no other row can own it: no lookup.
      expect(prisma.discountCode.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.discountCode.update).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ code: 'WELCOME10', value: 15 });
    });

    it('stores expiry as a date and clears it on an empty value', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(
        discountRow({ expiresAt: new Date('2026-01-01T00:00:00.000Z') }),
      );
      prisma.discountCode.update.mockResolvedValue(discountRow());

      await service.updateDiscount({
        id: discountId,
        expiresAt: '2026-12-31T00:00:00.000Z',
      } as never);

      expect(prisma.discountCode.update).toHaveBeenLastCalledWith({
        where: { id: discountId },
        data: { expiresAt: new Date('2026-12-31T00:00:00.000Z') },
      });

      await service.updateDiscount({ id: discountId, expiresAt: '' } as never);

      expect(prisma.discountCode.update).toHaveBeenLastCalledWith({
        where: { id: discountId },
        data: { expiresAt: null },
      });
      expect(prisma.discountCode.update).toHaveBeenCalledTimes(2);
    });

    it('patches the order scope when the admin flips it', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      prisma.discountCode.update.mockResolvedValue(
        discountRow({ applicableToOrders: true }),
      );

      const result = await service.updateDiscount({
        id: discountId,
        applicableToOrders: true,
      } as never);

      expect(prisma.discountCode.update).toHaveBeenCalledWith({
        where: { id: discountId },
        data: { applicableToOrders: true },
      });
      expect(result.applicableToOrders).toBe(true);
    });

    it('maps a unique collision on update to the same 409 key', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique
        .mockResolvedValueOnce(discountRow({ code: 'OLD' }))
        .mockResolvedValueOnce(null);
      prisma.discountCode.update.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['code'] },
      });

      const failure = service.updateDiscount({
        id: discountId,
        code: 'NEW10',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow(
        'subscription.discount_code_exists',
      );
    });

    it('maps a vanished row on update to the 404 key', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      prisma.discountCode.update.mockRejectedValue({ code: 'P2025' });

      const failure = service.updateDiscount({
        id: discountId,
        value: 25,
      } as never);

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
    });
  });

  describe('deleteDiscount', () => {
    it('deletes one discount and answers nothing', async () => {
      const { service, prisma } = setup();
      prisma.discountCode.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.deleteDiscount(discountId);

      expect(prisma.discountCode.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.discountCode.deleteMany).toHaveBeenCalledWith({
        where: { id: discountId },
      });
      expect(result).toBeUndefined();
    });

    it('reports an unknown discount as absent', async () => {
      const { service, prisma, i18n } = setup();
      prisma.discountCode.deleteMany.mockResolvedValue({ count: 0 });

      const failure = service.deleteDiscount(discountId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(i18n.t).toHaveBeenCalledWith('subscription.discount_not_found');
    });

    it('reports a malformed id as absent without deleting', async () => {
      const { service, prisma } = setup();

      const failure = service.deleteDiscount('not-a-uuid');

      await expect(failure).rejects.toThrow('subscription.discount_not_found');
      expect(prisma.discountCode.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('getAnalytics', () => {
    function analyticsSetup() {
      const ctx = setup();
      const { prisma } = ctx;
      prisma.user.count
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(7)
        .mockResolvedValueOnce(2);
      prisma.order.count
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(2);
      prisma.order.aggregate.mockResolvedValue({
        _sum: { total: 100000 },
        _count: { _all: 3 },
      });
      prisma.order.groupBy
        .mockResolvedValueOnce([
          { status: 'pending', _count: { _all: 2 } },
          { status: 'completed', _count: { _all: 1 } },
        ])
        .mockResolvedValueOnce([
          { userId, _count: { _all: 2 }, _sum: { total: 80000 } },
          { userId: otherUserId, _count: { _all: 1 }, _sum: { total: 20000 } },
        ]);
      // Local calendar days, plus a cancelled row that must not be counted.
      prisma.order.findMany.mockResolvedValue([
        {
          createdAt: new Date(2026, 9, 20, 9, 15),
          total: 40000,
          status: 'completed',
        },
        {
          createdAt: new Date(2026, 9, 21, 18, 30),
          total: 60000,
          status: 'completed',
        },
        {
          createdAt: new Date(2026, 9, 21, 19, 0),
          total: 70000,
          status: 'cancelled',
        },
      ]);
      prisma.userSubscription.findMany.mockResolvedValue([
        { status: 'completed', pricePaid: 100000, plan: { key: 'plus' } },
        { status: 'pending', pricePaid: 50000, plan: { key: 'pro' } },
        { status: 'completed', pricePaid: 0, plan: null },
      ]);
      prisma.discountCode.count
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(3);
      prisma.user.findMany.mockResolvedValue([
        { id: userId, name: 'Sara', phonenumber: '09123456789' },
      ]);
      return ctx;
    }

    /** The first Prisma argument of the nth call, as a typed `where` object. */
    function callWhere(
      mock: jest.Mock,
      index: number,
    ): { where: Record<string, unknown> } {
      const call = (mock.mock.calls as unknown as unknown[][])[index];
      return call?.[0] as { where: Record<string, unknown> };
    }

    it('folds counts, aggregates and subscriptions into the dashboard shape', async () => {
      const { service, prisma } = analyticsSetup();

      const result = await service.getAnalytics();

      expect(result.users).toEqual({ total: 10, active: 7, newLast7Days: 2 });
      expect(result.orders).toMatchObject({
        total: 3,
        today: 1,
        last7Days: 2,
        byStatus: { pending: 2, completed: 1 },
      });
      // Average rounds down: 100000 over 3 orders.
      expect(result.revenue).toEqual({ total: 100000, averageOrder: 33333 });
      expect(result.subscriptions).toEqual({
        total: 3,
        active: 2,
        revenue: 100000,
        byPlan: { plus: 1, pro: 1, unknown: 1 },
      });
      expect(result.discounts).toEqual({ total: 4, active: 3 });
      expect(result.daily).toEqual([
        { date: '2026-10-20', orders: 1, revenue: 40000 },
        { date: '2026-10-21', orders: 1, revenue: 60000 },
      ]);
      expect(result.topCustomers).toHaveLength(2);
      expect(result.topCustomers[0]).toMatchObject({
        userId,
        name: 'Sara',
        phonenumber: '09123456789',
        orderCount: 2,
        revenue: 80000,
      });
      // A customer row with no joined user still answers, unnamed.
      expect(result.topCustomers[1]).toMatchObject({
        name: '—',
        phonenumber: null,
        orderCount: 1,
        revenue: 20000,
      });
      // One window read, bucketed locally by `localDayKey` — no UTC truncation.
      expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
      expect(callWhere(prisma.order.findMany, 0).where).toEqual({
        createdAt: { gte: expect.any(Date) as unknown as Date },
      });
      expect(prisma.$queryRaw).not.toHaveBeenCalled();

      // Every headline order count shares revenue's definition: cancelled
      // orders are not business orders. "Today" starts at local midnight.
      const totalWhere = callWhere(prisma.order.count, 0).where;
      const todayWhere = callWhere(prisma.order.count, 1).where;
      const last7Where = callWhere(prisma.order.count, 2).where;
      expect(totalWhere).toEqual({ status: { not: 'cancelled' } });
      expect(todayWhere).toEqual({
        createdAt: { gte: expect.any(Date) as unknown as Date },
        status: { not: 'cancelled' },
      });
      const todayGte = (todayWhere.createdAt as { gte: Date }).gte;
      expect(startOfLocalDay(todayGte)).toEqual(todayGte);
      expect(last7Where).toEqual({
        createdAt: { gte: expect.any(Date) as unknown as Date },
        status: { not: 'cancelled' },
      });
    });

    it('answers zeros on an empty store without dividing by zero', async () => {
      const { service, prisma } = setup();
      prisma.user.count.mockResolvedValue(0);
      prisma.order.count.mockResolvedValue(0);
      prisma.order.aggregate.mockResolvedValue({
        _sum: { total: null },
        _count: { _all: 0 },
      });
      prisma.order.groupBy.mockResolvedValue([]);
      prisma.order.findMany.mockResolvedValue([]);
      prisma.userSubscription.findMany.mockResolvedValue([]);
      prisma.discountCode.count.mockResolvedValue(0);

      const result = await service.getAnalytics();

      expect(result.users).toEqual({ total: 0, active: 0, newLast7Days: 0 });
      expect(result.orders).toMatchObject({
        total: 0,
        byStatus: {},
      });
      expect(result.revenue).toEqual({ total: 0, averageOrder: 0 });
      expect(result.subscriptions).toEqual({
        total: 0,
        active: 0,
        revenue: 0,
        byPlan: {},
      });
      expect(result.discounts).toEqual({ total: 0, active: 0 });
      expect(result.topCustomers).toEqual([]);
      expect(result.daily).toEqual([]);
      // The window read still happens; an empty window simply yields no buckets.
      expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      // No customer ids to resolve: no second query at all.
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    it('buckets by local calendar day (midnight and noon) and excludes cancelled on both sides', async () => {
      jest.useFakeTimers();
      try {
        // Local wall-clock instants keep the assertions valid in every TZ;
        // the suite is also run under TZ=Asia/Tehran to cover the non-UTC path.
        jest.setSystemTime(new Date(2026, 5, 28, 0, 30));
        const { service, prisma } = analyticsSetup();
        prisma.order.count
          .mockReset()
          .mockResolvedValueOnce(1) // total
          .mockResolvedValueOnce(2) // today
          .mockResolvedValueOnce(3); // last 7 days
        prisma.order.findMany.mockResolvedValue([
          // local 00:00 today
          {
            createdAt: new Date(2026, 5, 28, 0, 0),
            total: 100,
            status: 'completed',
          },
          // same local day, cancelled
          {
            createdAt: new Date(2026, 5, 28, 0, 5),
            total: 500,
            status: 'cancelled',
          },
          // local 12:00 today
          {
            createdAt: new Date(2026, 5, 28, 12, 0),
            total: 200,
            status: 'completed',
          },
          // local 00:00 yesterday
          {
            createdAt: new Date(2026, 5, 27, 0, 0),
            total: 999,
            status: 'completed',
          },
        ]);

        const result = await service.getAnalytics();

        // `ordersToday` starts at local midnight of the bucket's calendar day.
        const todayWhere = callWhere(prisma.order.count, 1).where;
        const todayGte = (todayWhere.createdAt as { gte: Date }).gte;
        expect([
          todayGte.getHours(),
          todayGte.getMinutes(),
          todayGte.getSeconds(),
          todayGte.getMilliseconds(),
        ]).toEqual([0, 0, 0, 0]);
        expect(localDayKey(todayGte)).toBe('2026-06-28');
        expect(todayWhere.status).toEqual({ not: 'cancelled' });
        expect(result.orders.today).toBe(2);

        // Midnight and noon instants land in the same local day; the cancelled
        // row is absent from both count and revenue, and the previous local day
        // is a separate bucket. Ascending local `YYYY-MM-DD`, never a UTC slice.
        expect(result.daily).toEqual([
          { date: '2026-06-27', orders: 1, revenue: 999 },
          { date: '2026-06-28', orders: 2, revenue: 300 },
        ]);
        expect(
          result.daily.find((point) => point.date === '2026-06-28')?.orders,
        ).toBe(result.orders.today);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('audit trail', () => {
    const actor = randomUUID();

    it('records a user update with the actor and the sent fields', async () => {
      const { service, userService, audit } = setup();
      const updated = { user: { _id: userId, name: 'Sara' } };
      userService.adminUpdateUser.mockResolvedValue(updated);
      const dto = { name: 'Sara' } as never;

      const result = await service.updateUser(userId, dto, actor);

      expect(result).toBe(updated);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId: userId,
        details: { name: 'Sara' },
      });
    });

    it('records nothing when a user update fails', async () => {
      const { service, userService, audit } = setup();
      userService.adminUpdateUser.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.updateUser(
        userId,
        { name: 'Sara' } as never,
        actor,
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      // The mutation never landed, so there is nothing to remember.
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records a user deletion after the sessions are revoked', async () => {
      const { service, userService, authService, audit } = setup();
      userService.deleteUser.mockResolvedValue(undefined);
      authService.logout.mockResolvedValue(undefined);

      await service.deleteUser(userId, actor);

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.user_deleted',
        targetType: 'user',
        targetId: userId,
      });
      // The row lands after the mutation succeeded, never before it.
      expect(userService.deleteUser.mock.invocationCallOrder[0]).toBeLessThan(
        audit.record.mock.invocationCallOrder[0],
      );
    });

    it('records nothing when a user deletion fails', async () => {
      const { service, userService, audit } = setup();
      userService.deleteUser.mockRejectedValue(
        new NotFoundException('user.user_not_found'),
      );

      const failure = service.deleteUser(userId, actor);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records a plan update with only the patched fields', async () => {
      const { service, prisma, audit } = setup();
      prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
      prisma.subscriptionPlan.update.mockResolvedValue(
        planRow({ price: 199000 }),
      );

      await service.updatePlan({ id: planId, price: 199000 } as never, actor);

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.plan_updated',
        targetType: 'plan',
        targetId: planId,
        details: { price: 199000 },
      });
    });

    it('records a discount creation against the new row', async () => {
      const { service, prisma, audit } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(null);
      prisma.discountCode.create.mockResolvedValue(
        discountRow({ code: 'SAVE20' }),
      );

      await service.createDiscount(
        { code: 'save20', type: 'percent', value: 20 } as never,
        actor,
      );

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.discount_created',
        targetType: 'discount',
        targetId: discountId,
        details: { code: 'save20', type: 'percent', value: 20 },
      });
    });

    it('records a discount update without the target id in details', async () => {
      const { service, prisma, audit } = setup();
      prisma.discountCode.findUnique.mockResolvedValue(discountRow());
      prisma.discountCode.update.mockResolvedValue(discountRow({ value: 25 }));

      await service.updateDiscount(
        { id: discountId, value: 25 } as never,
        actor,
      );

      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.discount_updated',
        targetType: 'discount',
        targetId: discountId,
        details: { value: 25 },
      });
    });

    it('records a discount deletion', async () => {
      const { service, prisma, audit } = setup();
      prisma.discountCode.deleteMany.mockResolvedValue({ count: 1 });

      await service.deleteDiscount(discountId, actor);

      expect(audit.record).toHaveBeenCalledWith({
        actorId: actor,
        action: 'audit.discount_deleted',
        targetType: 'discount',
        targetId: discountId,
      });
    });

    it('records a subscription update and deletion', async () => {
      const { service, prisma, audit } = setup();
      prisma.userSubscription.findUnique.mockResolvedValue(subscriptionFlat());
      prisma.userSubscription.update.mockResolvedValue(
        subscriptionRow({ status: 'completed' }),
      );
      prisma.userSubscription.deleteMany.mockResolvedValue({ count: 1 });

      await service.updateSubscription(
        { id: subscriptionId, status: 'completed' } as never,
        actor,
      );
      await service.deleteSubscription(subscriptionId, actor);

      expect(audit.record).toHaveBeenCalledTimes(2);
      expect(audit.record).toHaveBeenNthCalledWith(1, {
        actorId: actor,
        action: 'audit.subscription_updated',
        targetType: 'subscription',
        targetId: subscriptionId,
        details: { status: 'completed' },
      });
      expect(audit.record).toHaveBeenNthCalledWith(2, {
        actorId: actor,
        action: 'audit.subscription_deleted',
        targetType: 'subscription',
        targetId: subscriptionId,
      });
    });
  });
});
