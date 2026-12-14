/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from 'src/auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';
import { GetReportsOverviewDto } from './dto/get-reports-overview.dto';
import { GetProfitLossDto } from './dto/get-profit-loss.dto';
import { ReportsController } from './reports.controller';

const ownerId = randomUUID();
const employeeId = randomUUID();

/** `THROTTLER_LIMIT + name` in @nestjs/throttler v6. */
const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const TTL_METADATA = 'THROTTLER:TTLdefault';

/** A handler read as a value: its metadata is inspected, never its body. */
type Handler = (...args: never[]) => unknown;

function setup() {
  const service = {
    getOverview: jest.fn<
      Promise<unknown>,
      [string, GetReportsOverviewDto, (string | undefined)?]
    >(),
    getProfitLoss: jest.fn<
      Promise<unknown>,
      [string, { from?: string; to?: string }]
    >(),
    exportProfitLossCsv: jest.fn<
      Promise<unknown>,
      [string, { from?: string; to?: string }]
    >(),
  };
  const results = new ResponseFactory();
  const controller = new ReportsController(service as never, results);
  const res = { header: jest.fn(), send: jest.fn() };
  return { controller, service, res };
}

function profitLossQuery(): GetProfitLossDto {
  return Object.assign(new GetProfitLossDto(), {
    from: '2026-01-10',
    to: '2026-01-12',
  });
}

function overviewQuery() {
  return Object.assign(new GetReportsOverviewDto(), {
    include: ['shifts'] as GetReportsOverviewDto['include'],
  });
}

describe('ReportsController', () => {
  describe('getOverview', () => {
    it('forces the shift section to the employee token identity', async () => {
      const { controller, service } = setup();
      const query = overviewQuery();

      const result = await controller.getOverview(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      // The tenant stays the owner, but the payroll-grade section is narrowed
      // to the caller — exactly what `/shift/report` already does.
      expect(service.getOverview).toHaveBeenCalledWith(
        ownerId,
        query,
        employeeId,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('reports.overview_fetched');
    });

    it('leaves the shift section unforced for the owner', async () => {
      const { controller, service } = setup();
      const query = overviewQuery();

      await controller.getOverview(query, {
        userId: ownerId,
        ownerId,
        role: 'user',
      } as never);

      expect(service.getOverview).toHaveBeenCalledWith(
        ownerId,
        query,
        undefined,
      );
    });
  });

  describe('getProfitLoss', () => {
    it('forwards the owner tenant and returns the statement with its message', async () => {
      const { controller, service } = setup();
      const query = profitLossQuery();
      const statement = { netProfit: 100 };
      service.getProfitLoss.mockResolvedValue(statement);

      const result = await controller.getProfitLoss(query, {
        userId: ownerId,
        ownerId,
        role: 'user',
      } as never);

      expect(service.getProfitLoss).toHaveBeenCalledWith(ownerId, query);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('reports.profit_loss_fetched');
    });

    it('keeps an employee on the owner tenant, not their own empty one', async () => {
      const { controller, service } = setup();
      const query = profitLossQuery();

      await controller.getProfitLoss(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.getProfitLoss).toHaveBeenCalledWith(ownerId, query);
      expect(service.getProfitLoss).not.toHaveBeenCalledWith(
        employeeId,
        expect.anything(),
      );
    });
  });

  describe('exportProfitLoss', () => {
    it('takes over the reply with the CSV and download headers', async () => {
      const { controller, service, res } = setup();
      const query = profitLossQuery();
      const csv = '\uFEFFsection,metric,value\nprofit_loss,revenue,100\n';
      service.exportProfitLossCsv.mockResolvedValue({
        csv,
        filename: 'profit-loss-2026-01-10_2026-01-12.csv',
      });

      await controller.exportProfitLoss(
        query,
        res as never,
        {
          userId: ownerId,
          ownerId,
          role: 'user',
        } as never,
      );

      expect(service.exportProfitLossCsv).toHaveBeenCalledWith(ownerId, query);
      expect(res.header).toHaveBeenCalledWith(
        'Content-Type',
        'text/csv; charset=utf-8',
      );
      expect(res.header).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="profit-loss-2026-01-10_2026-01-12.csv"',
      );
      expect(res.send).toHaveBeenCalledWith(csv);
    });

    it('propagates a service failure without touching the socket', async () => {
      const { controller, service, res } = setup();
      service.exportProfitLossCsv.mockRejectedValue(
        new Error('reports.invalid_range'),
      );

      await expect(
        controller.exportProfitLoss(
          profitLossQuery(),
          res as never,
          {
            userId: ownerId,
            ownerId,
            role: 'user',
          } as never,
        ),
      ).rejects.toThrow('reports.invalid_range');
      // Headers are written only after the statement resolves, so a rejected
      // range still reaches `AllExceptionsFilter` as JSON.
      expect(res.header).not.toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    });
  });

  describe('capability enforcement (#258)', () => {
    const handler: Handler = ReportsController.prototype.getOverview;

    function guardsOf(target: Handler) {
      return (Reflect.getMetadata(GUARDS_METADATA, target) ?? []) as unknown[];
    }

    function requiredOf(target: Handler) {
      return Reflect.getMetadata(REQUIRED_CAPABILITIES, target) as
        | string[]
        | undefined;
    }

    /** One authenticated caller, as the JWT guard would leave it. */
    function callerContext(target: Handler, user: Record<string, unknown>) {
      return {
        getHandler: () => target,
        switchToHttp: () => ({ getRequest: () => ({ user }) }),
      } as never;
    }

    it('requires reports:read behind JWT and roles', () => {
      const guards = guardsOf(handler);

      expect(requiredOf(handler)).toEqual(['reports:read']);
      expect(guards.indexOf(JwtAuthGuard)).toBe(0);
      expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
        guards.indexOf(JwtAuthGuard),
      );
      expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
        guards.indexOf(RolesGuard),
      );
    });

    it('applies the same grant to the P&L routes and throttles only the CSV export', () => {
      const json: Handler = ReportsController.prototype.getProfitLoss;
      const csv: Handler = ReportsController.prototype.exportProfitLoss;

      for (const route of [json, csv]) {
        expect(requiredOf(route)).toEqual(['reports:read']);
        const guards = guardsOf(route);
        expect(guards.indexOf(JwtAuthGuard)).toBe(0);
        expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
          guards.indexOf(JwtAuthGuard),
        );
        expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
          guards.indexOf(RolesGuard),
        );
      }

      // Both throttling halves on the raw export: metadata AND the guard. The
      // global `ThrottlerSkipGuard` is inert, so `@Throttle` alone does nothing.
      expect(guardsOf(csv)).toContain(ThrottlerGuard);
      expect(guardsOf(json)).not.toContain(ThrottlerGuard);
      expect(Reflect.getMetadata(LIMIT_METADATA, csv)).toBe(30);
      expect(Reflect.getMetadata(TTL_METADATA, csv)).toBe(60000);
    });

    it('denies an employee without reports:read', async () => {
      const { controller, service } = setup();
      const guard = new CapabilitiesGuard(new Reflector());
      const ctx = callerContext(handler, {
        role: 'employee',
        capabilities: ['shifts:read'],
      });

      const read = async () => {
        guard.canActivate(ctx);
        return controller.getOverview(overviewQuery(), {
          userId: employeeId,
          ownerId,
          role: 'employee',
        } as never);
      };

      await expect(read()).rejects.toThrow(ForbiddenException);
      // The denial happens before the handler: no overview is computed.
      expect(service.getOverview).not.toHaveBeenCalled();
    });

    it('admits an employee holding reports:read', async () => {
      const { controller, service } = setup();
      const guard = new CapabilitiesGuard(new Reflector());
      const ctx = callerContext(handler, {
        role: 'employee',
        capabilities: ['reports:read'],
      });
      service.getOverview.mockResolvedValue({ revenueToday: 0 });

      expect(guard.canActivate(ctx)).toBe(true);
      await controller.getOverview(overviewQuery(), {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.getOverview).toHaveBeenCalledTimes(1);
    });

    it('leaves the owner and admin unlimited', () => {
      const guard = new CapabilitiesGuard(new Reflector());

      expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
        true,
      );
      expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
        true,
      );
    });
  });
});
