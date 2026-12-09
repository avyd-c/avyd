/*
 * The audit read stays behind the admin role and both auth guards, and it
 * delegates the validated query untouched — the handler maps nothing by hand.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuditController } from './audit.controller';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { PaginatedResult } from 'src/common/response/result';

function setup() {
  const auditService = { listAuditLogs: jest.fn() };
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
});
