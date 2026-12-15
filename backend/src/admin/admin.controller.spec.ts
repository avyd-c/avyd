/*
 * Route handlers are read as values here so their decorator metadata can be
 * inspected; the ones that are invoked are called directly.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult, PaginatedResult } from 'src/common/response/result';
import { toPlanResponse } from 'src/subscription/services/subscription.service';

const targetId = randomUUID();
const selfId = randomUUID();
const planId = randomUUID();

/** `THROTTLER_LIMIT + name` in @nestjs/throttler v6. */
const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const TTL_METADATA = 'THROTTLER:TTLdefault';

const LIMITS = {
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
  storageBytes: null,
};

/** What the service hands the controller: the wire shape, already mapped. */
function planView(over: Record<string, unknown> = {}) {
  return {
    id: planId,
    key: 'plus',
    name: 'پلاس',
    description: 'سفارش‌دهی، انبار و رسپی، هوش مصنوعی',
    price: 129000,
    sortOrder: 2,
    isActive: true,
    limits: { ...LIMITS },
    ...over,
  };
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
    ...LIMITS,
    ...over,
  };
}

function setup() {
  const adminService = {
    getUsers: jest.fn(),
    getUser: jest.fn(),
    updateUser: jest.fn(),
    deleteUser: jest.fn(),
    getPlans: jest.fn(),
    updatePlan: jest.fn(),
    getDiscounts: jest.fn(),
    getSubscriptions: jest.fn(),
  };
  const orderService = {
    adminListOrders: jest.fn(),
    adminGetOrder: jest.fn(),
  };
  const controller = new AdminController(
    adminService as never,
    orderService as never,
    new ResponseFactory(),
  );

  // The real service behind that controller stub: the plan rules are asserted
  // against the code that runs in production, not against a mock.
  const userService = {
    getUsers: jest.fn(),
    getUser: jest.fn(),
    adminUpdateUser: jest.fn(),
    deleteUser: jest.fn(),
  };
  const authService = { logout: jest.fn() };
  const i18n = { t: jest.fn((key: string) => key) };
  const prisma = {
    subscriptionPlan: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  const service = new AdminService(
    userService as never,
    authService as never,
    i18n as never,
    prisma as never,
    { record: jest.fn() } as never,
  );

  return {
    controller,
    adminService,
    orderService,
    service,
    userService,
    authService,
    i18n,
    prisma,
  };
}

describe('AdminController', () => {
  describe('getUsers', () => {
    it('returns the page as data plus pagination meta', async () => {
      const { controller, adminService } = setup();
      adminService.getUsers.mockResolvedValue({
        items: [{ _id: 'u1' }],
        total: 1,
      });
      const query = {
        pageNumber: 1,
        pageSize: 10,
        searchOrDefault: '',
        roleOrDefault: 'all',
      } as never;

      const result = await controller.getUsers(query);

      expect(adminService.getUsers).toHaveBeenCalledWith(query);
      expect(result).toBeInstanceOf(PaginatedResult);
      expect(result).toMatchObject({ page: 1, limit: 10, total: 1 });
    });
  });

  describe('getDiscounts', () => {
    it('hands the validated query to the service and paginates the answer', async () => {
      const { controller, adminService } = setup();
      adminService.getDiscounts.mockResolvedValue({
        items: [{ code: 'WELCOME10' }],
        total: 1,
        page: 2,
        limit: 50,
      });
      const query = { pageNumber: 2, pageSize: 50 } as never;

      const result = await controller.getDiscounts(query);

      expect(adminService.getDiscounts).toHaveBeenCalledWith(query);
      expect(result).toBeInstanceOf(PaginatedResult);
      expect(result).toMatchObject({ page: 2, limit: 50, total: 1 });
    });
  });

  describe('getSubscriptions', () => {
    it('hands the validated query to the service and paginates the answer', async () => {
      const { controller, adminService } = setup();
      adminService.getSubscriptions.mockResolvedValue({
        items: [{ id: 's1' }],
        total: 1,
        page: 1,
        limit: 20,
      });
      const query = { pageNumber: 1, pageSize: 20 } as never;

      const result = await controller.getSubscriptions(query);

      expect(adminService.getSubscriptions).toHaveBeenCalledWith(query);
      expect(result).toBeInstanceOf(PaginatedResult);
      expect(result).toMatchObject({ page: 1, limit: 20, total: 1 });
    });
  });

  describe('getUser', () => {
    it('reads one user by a validated id param', async () => {
      const { controller, adminService } = setup();
      adminService.getUser.mockResolvedValue({ user: { _id: targetId } });

      const result = await controller.getUser({ id: targetId } as never);

      expect(adminService.getUser).toHaveBeenCalledWith(targetId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('user.info_sent_successfully');
    });
  });

  describe('updateUser', () => {
    it('hands the validated body to the service with a message key', async () => {
      const { controller, adminService } = setup();
      adminService.updateUser.mockResolvedValue({ user: { _id: targetId } });
      const dto = { name: 'Sara' } as never;

      const result = await controller.updateUser(
        { id: targetId } as never,
        dto,
        { userId: selfId } as never,
      );

      // Multipart parsing and the whitelist live in `UploadFormInterceptor`
      // and the global pipe now — by the time the handler runs, `dto` is
      // already validated, so the handler only delegates, plus the actor.
      expect(adminService.updateUser).toHaveBeenCalledTimes(1);
      expect(adminService.updateUser).toHaveBeenCalledWith(
        targetId,
        dto,
        selfId,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('user.info_updated_successfully');
    });
  });

  describe('deleteUser', () => {
    it('refuses self-deletion with a bare key and never touches the service', async () => {
      const { controller, adminService } = setup();

      const failure = controller.deleteUser(
        { id: selfId } as never,
        { userId: selfId } as never,
      );

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('admin.user_cannot_delete_self');
      expect(adminService.deleteUser).not.toHaveBeenCalled();
    });

    it('deletes another user and answers message-only', async () => {
      const { controller, adminService } = setup();
      adminService.deleteUser.mockResolvedValue(undefined);

      const result = await controller.deleteUser(
        { id: targetId } as never,
        { userId: selfId } as never,
      );

      expect(adminService.deleteUser).toHaveBeenCalledWith(targetId, selfId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('admin.user_deleted');
      expect(result.data).toBeNull();
    });
  });

  describe('plans', () => {
    describe('GET /admin/plans', () => {
      it('answers the whole catalogue with the plans_fetched key', async () => {
        const { controller, adminService } = setup();
        // The retired row is why this route is not `listActivePlans`: an admin
        // can only re-activate a plan they can still see.
        const retired = planView({ id: 'retired', isActive: false });
        const rows = [planView(), retired];
        adminService.getPlans.mockResolvedValue(rows);

        const result = await controller.getPlans();

        expect(adminService.getPlans).toHaveBeenCalledWith();
        expect(result).toBeInstanceOf(MessageResult);
        expect(result.messageKey).toBe('subscription.plans_fetched');
        expect(result.data).toEqual(rows);
      });

      it('stays behind the admin role and both auth guards', () => {
        const handler = AdminController.prototype.getPlans;
        const roles = Reflect.getMetadata('roles', handler) as unknown;
        const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
          | unknown[]
          | undefined;

        expect(roles).toEqual(['admin']);
        expect(guards).toContain(JwtAuthGuard);
        expect(guards).toContain(RolesGuard);
        // A read: like the reads above it, no throttle pair.
        expect(guards).not.toContain(ThrottlerGuard);
      });
    });

    describe('POST /admin/plans/update', () => {
      it('answers the updated plan with the plan_updated key', async () => {
        const { controller, adminService } = setup();
        const updated = planView({ price: 199000 });
        adminService.updatePlan.mockResolvedValue(updated);
        const dto = { id: planId, price: 199000 } as never;

        const result = await controller.updatePlan(dto, {
          userId: selfId,
        } as never);

        // A JSON body, so no `@UploadForm`: the global pipe has already run
        // `whitelist + forbidNonWhitelisted` over `AdminUpdatePlanDto` and the
        // handler only delegates, plus the actor.
        expect(adminService.updatePlan).toHaveBeenCalledTimes(1);
        expect(adminService.updatePlan).toHaveBeenCalledWith(dto, selfId);
        expect(result).toBeInstanceOf(MessageResult);
        expect(result.messageKey).toBe('subscription.plan_updated');
        expect(result.data).toEqual(updated);
      });

      it('throttles the mutation 20/min, metadata and route guard together', () => {
        const handler = AdminController.prototype.updatePlan;
        const roles = Reflect.getMetadata('roles', handler) as unknown;
        const limit = Reflect.getMetadata(LIMIT_METADATA, handler) as unknown;
        const ttl = Reflect.getMetadata(TTL_METADATA, handler) as unknown;
        const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
          | unknown[]
          | undefined;

        // `@Throttle` alone enforces nothing: the global `ThrottlerSkipGuard`
        // reads a metadata key v6 never writes.
        expect(roles).toEqual(['admin']);
        expect(guards).toContain(JwtAuthGuard);
        expect(guards).toContain(RolesGuard);
        expect(guards).toContain(ThrottlerGuard);
        expect(limit).toBe(20);
        expect(ttl).toBe(60000);
      });
    });

    describe('the catalogue read', () => {
      it('lists every plan in catalogue order, retired row included', async () => {
        const { service, prisma } = setup();
        const free = planRow({ id: randomUUID(), key: 'free', price: 0 });
        const pro = planRow({ id: randomUUID(), key: 'pro', isActive: false });
        prisma.subscriptionPlan.findMany.mockResolvedValue([free, pro]);

        const result = await service.getPlans();

        // No `where`, unlike the storefront's `isActive: true`.
        expect(prisma.subscriptionPlan.findMany).toHaveBeenCalledWith({
          orderBy: { sortOrder: 'asc' },
        });
        expect(result).toHaveLength(2);
        expect(result[1]).toMatchObject({ key: 'pro', isActive: false });
      });

      it('maps rows with the wire mapper the storefront already reads', async () => {
        const { service, prisma } = setup();
        const row = planRow();
        prisma.subscriptionPlan.findMany.mockResolvedValue([row]);

        const result = await service.getPlans();

        // One mapper, `toPlanResponse`, not a second copy of it here.
        expect(result).toEqual([toPlanResponse(row as never)]);
      });
    });

    describe('the update rules', () => {
      it('reports an unknown id as absent and writes nothing', async () => {
        const { service, prisma, i18n } = setup();
        prisma.subscriptionPlan.findUnique.mockResolvedValue(null);

        const failure = service.updatePlan({ id: planId } as never);

        // A plan belongs to no tenant, so there is no owner to fail a
        // permission check for: an unknown id is absent, and absent is a 404,
        // never a 403.
        await expect(failure).rejects.toBeInstanceOf(NotFoundException);
        await expect(failure).rejects.toThrow('subscription.plan_not_found');
        expect(prisma.subscriptionPlan.findUnique).toHaveBeenCalledTimes(1);
        expect(prisma.subscriptionPlan.findUnique).toHaveBeenCalledWith({
          where: { id: planId },
        });
        expect(i18n.t).toHaveBeenCalledWith('subscription.plan_not_found');
        // The throw precedes every write path, whichever one it might use.
        expect(prisma.subscriptionPlan.update).not.toHaveBeenCalled();
        expect(prisma.subscriptionPlan.findMany).not.toHaveBeenCalled();
      });

      it('writes only the field the admin sent: no key, sortOrder or limits', async () => {
        const { service, prisma } = setup();
        prisma.subscriptionPlan.findUnique.mockResolvedValue(planRow());
        const updated = planRow({ price: 199000 });
        prisma.subscriptionPlan.update.mockResolvedValue(updated);
        const dto = { id: planId, price: 199000 } as never;

        const result = await service.updatePlan(dto);

        // An exact deep match, so an extra `key`/`sortOrder`/`limits` key in
        // the payload fails this.
        expect(prisma.subscriptionPlan.update).toHaveBeenCalledWith({
          where: { id: planId },
          data: { price: 199000 },
        });
        // The answer is the shared mapper's, over the saved row.
        expect(result).toEqual(toPlanResponse(updated as never));
        expect(result).toMatchObject({
          id: planId,
          key: 'plus',
          price: 199000,
          sortOrder: 2,
          isActive: true,
        });
        expect(result.limits).toEqual(LIMITS);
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
    });
  });
});
