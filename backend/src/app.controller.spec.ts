import { AppController } from './app.controller';
import { AppService } from './app.service';

function setup() {
  // `AppService` injects the shared cache manager and Prisma, but the greeting
  // never touches either. Building both classes by hand keeps the DI container
  // out of this unit test, so a missing provider cannot fail it.
  const cacheManager = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  const prisma = { $queryRaw: jest.fn() };
  const appService = new AppService(cacheManager as never, prisma as never);
  const appController = new AppController(appService);
  return { appController, appService, cacheManager, prisma };
}

describe('AppController', () => {
  describe('getHello', () => {
    it('answers the healthcheck with the greeting string', () => {
      const { appController } = setup();

      expect(appController.getHello()).toBe('Hello World!');
    });

    it('serves the greeting without reading or writing the cache', () => {
      const { appController, cacheManager } = setup();

      expect(appController.getHello()).toBe('Hello World!');
      // The healthcheck must stay free of shared state: a cold or unreachable
      // cache cannot make it report anything but the greeting.
      expect(cacheManager.get).not.toHaveBeenCalled();
      expect(cacheManager.set).not.toHaveBeenCalled();
      expect(cacheManager.del).not.toHaveBeenCalled();
    });

    it('delegates to AppService instead of shaping its own envelope', () => {
      const appService = { getHello: jest.fn().mockReturnValue('stub') };
      const appController = new AppController(appService as never);

      expect(appController.getHello()).toBe('stub');
      expect(appService.getHello).toHaveBeenCalledTimes(1);
    });
  });

  describe('ready', () => {
    it('delegates the readiness probe to AppService', async () => {
      const payload = { status: 'ok', database: 'up', cache: 'up' };
      const appService = { readiness: jest.fn().mockResolvedValue(payload) };
      const appController = new AppController(appService as never);

      await expect(appController.ready()).resolves.toBe(payload);
      expect(appService.readiness).toHaveBeenCalledTimes(1);
    });
  });
});
