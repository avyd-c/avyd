/*
 * The admin audit read stays behind the admin role and both auth guards, and
 * the tenant read is scoped to the token's owner. Both delegate the validated
 * query untouched — the handlers map nothing by hand.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { randomUUID } from 'crypto';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuditController } from './audit.controller';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { PaginatedResult } from 'src/common/response/result';

function setup() {
  const auditService = {
    listAuditLogs: jest.fn(),
    listTenantAuditLogs: jest.fn(),
  };
  const controller = new AuditController(
    auditService as never,
    new ResponseFactory(),
  );
  return { controller, auditService };
}

describe('AuditController', () => {
  describe('GET /audit/', () => {
    it('hands the validated query to the service and paginates the answer', async () => {
      const { controller, auditService } = setup();
      auditService.listAuditLogs.mockResolvedValue({
        items: [{ id: 'a1', action: 'audit.user_deleted' }],
        total: 1,
      });
      const query = { pageNumber: 2, pageSize: 50 } as never;

      const result = await controller.listAuditLogs(query);

      expect(auditService.listAuditLogs).toHaveBeenCalledTimes(1);
      expect(auditService.listAuditLogs).toHaveBeenCalledWith(query);
      expect(result).toBeInstanceOf(PaginatedResult);
      expect(result).toMatchObject({ page: 2, limit: 50, total: 1 });
    });

    it('stays behind the admin role and both auth guards', () => {
      const handler = AuditController.prototype.listAuditLogs;
      const roles = Reflect.getMetadata('roles', handler) as unknown;
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;

      expect(roles).toEqual(['admin']);
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);
      // A read: no throttle pair.
      expect(guards).not.toContain(ThrottlerGuard);
    });
  });

  describe('GET /audit/tenant', () => {
    it('scopes the query to the tenant on the token, never the query', async () => {
      const { controller, auditService } = setup();
      const ownerId = randomUUID();
      auditService.listTenantAuditLogs.mockResolvedValue({
        items: [],
        total: 0,
      });
      const query = { pageNumber: 1, pageSize: 20 } as never;
      const user = {
        userId: ownerId,
        ownerId,
        phonenumber: '09111111111',
        role: 'user',
      } as never;

      const result = await controller.listTenantAuditLogs(query, user);

      expect(auditService.listTenantAuditLogs).toHaveBeenCalledWith(
        ownerId,
        query,
      );
      expect(result).toBeInstanceOf(PaginatedResult);
    });

    it('forwards the action filter untouched', async () => {
      const { controller, auditService } = setup();
      const ownerId = randomUUID();
      auditService.listTenantAuditLogs.mockResolvedValue({
        items: [],
        total: 0,
      });
      const query = { action: 'employee.updated' } as never;
      const user = {
        userId: ownerId,
        ownerId,
        phonenumber: '09111111111',
        role: 'user',
      } as never;

      await controller.listTenantAuditLogs(query, user);

      expect(auditService.listTenantAuditLogs).toHaveBeenCalledWith(
        ownerId,
        query,
      );
    });

    it('falls back to the actor id when the token carries no owner claim', async () => {
      const { controller, auditService } = setup();
      const adminId = randomUUID();
      auditService.listTenantAuditLogs.mockResolvedValue({
        items: [],
        total: 0,
      });
      const user = {
        userId: adminId,
        ownerId: undefined,
        phonenumber: '09111111111',
        role: 'admin',
      } as never;

      await controller.listTenantAuditLogs(
        { pageNumber: 1, pageSize: 20 } as never,
        user,
      );

      expect(auditService.listTenantAuditLogs).toHaveBeenCalledWith(
        adminId,
        expect.anything(),
      );
    });

    it('is behind the owner/admin roles and both auth guards', () => {
      const handler = AuditController.prototype.listTenantAuditLogs;
      const roles = Reflect.getMetadata('roles', handler) as unknown;
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
        | unknown[]
        | undefined;

      expect(roles).toEqual(['user', 'admin']);
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);
      expect(guards).not.toContain(ThrottlerGuard);
    });
  });
});
