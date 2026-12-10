import { randomUUID } from 'crypto';
import { MessageResult } from 'src/common/response/result';
import { ResponseFactory } from 'src/common/response/response.factory';
import { GetReportsOverviewDto } from './dto/get-reports-overview.dto';
import { ReportsController } from './reports.controller';

const ownerId = randomUUID();
const employeeId = randomUUID();

function setup() {
  const service = {
    getOverview: jest.fn<
      Promise<unknown>,
      [string, GetReportsOverviewDto, (string | undefined)?]
    >(),
  };
  const results = new ResponseFactory();
  const controller = new ReportsController(service as never, results);
  return { controller, service };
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
});
