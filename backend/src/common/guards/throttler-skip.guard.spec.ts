/*
 * Route handlers are deliberately read as values throughout this file so their
 * decorator metadata can be inspected. They are never invoked.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  Throttle,
  ThrottlerException,
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerStorageService,
} from '@nestjs/throttler';
import { AdminController } from 'src/admin/admin.controller';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { InventoryController } from 'src/inventory/controller/inventory.controller';
import { RecipeController } from 'src/inventory/controller/recipe.controller';
import { CategoryController } from 'src/menu/controller/category.controller';
import { ItemController } from 'src/menu/controller/item.controller';
import { MenuController } from 'src/menu/controller/menu.controller';
import { OrderController } from 'src/order/controllers/order.controller';
import { UserController } from 'src/user/user.controller';
import { ThrottlerSkipGuard } from './throttler-skip.guard';

// `THROTTLER_LIMIT + name` in @nestjs/throttler v6 — concatenated with no
// separator, exactly as `ThrottlerGuard` looks them up. Spelled out here
// because `throttler.constants` is not re-exported from the package root.
const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const TTL_METADATA = 'THROTTLER:TTLdefault';

/** The metadata key the global skip guard reads — v6 never writes it. */
const SKIP_GUARD_KEY = 'throttle';

const TTL = 60_000;

const MODULE_OPTIONS: ThrottlerModuleOptions = {
  throttlers: [{ ttl: TTL, limit: 5 }],
};

type Handler = (...args: never[]) => unknown;
type ClassRef = new (...args: never[]) => object;

/** The guards read nothing beyond the handler, the class, `req.ip` and `res.header`. */
function contextFor(
  handler: Handler,
  classRef: ClassRef,
  ip = '203.0.113.7',
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => classRef,
    switchToHttp: () => ({
      getRequest: () => ({ ip, headers: {} }),
      getResponse: () => ({ header: () => undefined }),
    }),
  } as never;
}

/** Every `ThrottlerStorageService` registers expiry timers; clear them per test. */
const storages: ThrottlerStorageService[] = [];

async function setup() {
  const storage = new ThrottlerStorageService();
  storages.push(storage);
  const reflector = new Reflector();

  // Built by hand: no DI container, no Mongo, no Redis, no app bootstrap.
  const skipGuard = new ThrottlerSkipGuard(MODULE_OPTIONS, storage, reflector);
  const routeGuard = new ThrottlerGuard(MODULE_OPTIONS, storage, reflector);
  await skipGuard.onModuleInit();
  await routeGuard.onModuleInit();

  return { skipGuard, routeGuard };
}

class OncePerMinuteProbe {
  @Throttle({ default: { ttl: TTL, limit: 1 } })
  once() {
    return null;
  }
}

class ThreePerMinuteProbe {
  @Throttle({ default: { ttl: TTL, limit: 3 } })
  thrice() {
    return null;
  }
}

class UnthrottledProbe {
  always() {
    return null;
  }
}

type AuditedRoute = {
  route: string;
  limit: number;
  classRef: ClassRef;
  handler: Handler;
};

/**
 * Every authenticated write route that must carry BOTH `@Throttle` and a
 * route-level `ThrottlerGuard`. Read routes are deliberately absent — they stay
 * unthrottled.
 *
 * Three groups are excluded on purpose, each for a stated reason:
 * - `auth.controller.ts` — the declared reference pattern and off-limits here; its
 *   six routes already carry a route-level `ThrottlerGuard` and their limits are
 *   deliberately tight (refresh is 1/min). Untouched by this change.
 * - `UserController.check-phone` — unauthenticated (it exists to send an OTP), so
 *   it is not an authenticated write route. Already guarded at 3/min.
 * - the public routes (`/order/public/*`, `/menu/public/:slug`) — audited
 *   separately in `PUBLIC_ROUTES` below. They are unauthenticated, so they are
 *   not "authenticated write routes" even though they now carry a guard.
 */
const AUDITED_ROUTES: AuditedRoute[] = [
  {
    route: 'POST /menu/create',
    limit: 30,
    classRef: MenuController,
    handler: MenuController.prototype.createMenu,
  },
  {
    route: 'POST /menu/update',
    limit: 30,
    classRef: MenuController,
    handler: MenuController.prototype.updateMenu,
  },
  {
    route: 'DELETE /menu/:id',
    limit: 30,
    classRef: MenuController,
    handler: MenuController.prototype.deleteMenu,
  },
  {
    route: 'POST /item/create',
    limit: 30,
    classRef: ItemController,
    handler: ItemController.prototype.createItem,
  },
  {
    route: 'POST /item/update',
    limit: 30,
    classRef: ItemController,
    handler: ItemController.prototype.updateItem,
  },
  {
    route: 'DELETE /item/:id',
    limit: 30,
    classRef: ItemController,
    handler: ItemController.prototype.deleteItem,
  },
  {
    route: 'POST /category/create',
    limit: 30,
    classRef: CategoryController,
    handler: CategoryController.prototype.createCategory,
  },
  {
    route: 'POST /category/update',
    limit: 30,
    classRef: CategoryController,
    handler: CategoryController.prototype.updateCategory,
  },
  {
    route: 'DELETE /category/:id',
    limit: 30,
    classRef: CategoryController,
    handler: CategoryController.prototype.deleteCategory,
  },
  {
    route: 'POST /inventory/item/create',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.createItem,
  },
  {
    route: 'POST /inventory/item/update',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.updateItem,
  },
  {
    route: 'POST /inventory/import',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.importInventory,
  },
  {
    route: 'DELETE /inventory/item/:id',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.deleteItem,
  },
  {
    route: 'POST /inventory/stock-in',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.stockIn,
  },
  {
    route: 'POST /inventory/consume',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.consume,
  },
  {
    route: 'POST /inventory/adjust',
    limit: 60,
    classRef: InventoryController,
    handler: InventoryController.prototype.adjust,
  },
  {
    route: 'POST /recipe/upsert',
    limit: 60,
    classRef: RecipeController,
    handler: RecipeController.prototype.upsertRecipe,
  },
  {
    route: 'POST /recipe/sale-consume',
    limit: 60,
    classRef: RecipeController,
    handler: RecipeController.prototype.consumeSale,
  },
  {
    route: 'DELETE /recipe/menu-item/:menuItemId',
    limit: 60,
    classRef: RecipeController,
    handler: RecipeController.prototype.deleteRecipe,
  },
  {
    route: 'POST /order/status',
    limit: 30,
    classRef: OrderController,
    handler: OrderController.prototype.changeStatus,
  },
  {
    route: 'POST /admin/user/:id',
    limit: 20,
    classRef: AdminController,
    handler: AdminController.prototype.updateUser,
  },
  {
    route: 'DELETE /admin/user/:id',
    limit: 20,
    classRef: AdminController,
    handler: AdminController.prototype.deleteUser,
  },
  {
    route: 'POST /user/update',
    limit: 20,
    classRef: UserController,
    handler: UserController.prototype.updateProfile,
  },
  {
    route: 'POST /user/verify-email',
    limit: 20,
    classRef: UserController,
    handler: UserController.prototype.verifyEmail,
  },
  {
    route: 'POST /user/verify-phonenumber',
    limit: 20,
    classRef: UserController,
    handler: UserController.prototype.verifyPhonenumber,
  },
];

/** The four unauthenticated storefront routes that must really be throttled. */
const PUBLIC_ROUTES: AuditedRoute[] = [
  {
    route: 'POST /order/public/:slug',
    limit: 60,
    classRef: OrderController,
    handler: OrderController.prototype.createPublicOrder,
  },
  {
    route: 'POST /order/public/cancel',
    limit: 60,
    classRef: OrderController,
    handler: OrderController.prototype.cancelPublicOrder,
  },
  {
    route: 'GET /order/public/track/:id',
    limit: 60,
    classRef: OrderController,
    handler: OrderController.prototype.trackPublicOrder,
  },
  {
    route: 'GET /menu/public/:slug',
    limit: 60,
    classRef: MenuController,
    handler: MenuController.prototype.getPublicMenu,
  },
];

afterEach(() => {
  while (storages.length > 0) {
    storages.pop()?.onApplicationShutdown();
  }
});

describe('ThrottlerSkipGuard (the guard registered globally)', () => {
  it('never enforces, even on a handler carrying a 1/min @Throttle', async () => {
    const { skipGuard } = await setup();
    const context = contextFor(
      OncePerMinuteProbe.prototype.once,
      OncePerMinuteProbe,
    );

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(skipGuard.canActivate(context)).resolves.toBe(true);
    }
  });

  it('looks up a metadata key that @nestjs/throttler v6 never writes', () => {
    const handler = OncePerMinuteProbe.prototype.once;

    // The root cause, stated as an assertion: `Throttle` writes the v6 keys,
    // while `canActivate` reads `'throttle'`, which nothing defines — so
    // `throttlerMeta` is always undefined and the global guard always returns.
    expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(1);
    expect(
      Reflect.getMetadata(SKIP_GUARD_KEY, handler) as unknown,
    ).toBeUndefined();
  });
});

describe('ThrottlerGuard (the guard that has to sit on the route)', () => {
  it('admits the first three requests and rejects the fourth with a 429', async () => {
    const { routeGuard } = await setup();
    const context = contextFor(
      ThreePerMinuteProbe.prototype.thrice,
      ThreePerMinuteProbe,
    );

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await expect(routeGuard.canActivate(context)).resolves.toBe(true);
    }

    // Negative direction: past the limit the route is blocked, not merely flagged.
    await expect(routeGuard.canActivate(context)).rejects.toThrow(
      ThrottlerException,
    );
  });

  it('leaves a handler carrying no @Throttle unblocked under the skip guard', async () => {
    const { skipGuard } = await setup();
    const context = contextFor(
      UnthrottledProbe.prototype.always,
      UnthrottledProbe,
    );

    expect(
      Reflect.getMetadata(LIMIT_METADATA, context.getHandler()) as unknown,
    ).toBeUndefined();

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(skipGuard.canActivate(context)).resolves.toBe(true);
    }
  });
});

describe('throttle metadata on the authenticated write routes', () => {
  it.each(AUDITED_ROUTES)('$route carries a $limit/min limit', (audited) => {
    expect(
      Reflect.getMetadata(LIMIT_METADATA, audited.handler) as unknown,
    ).toBe(audited.limit);
    expect(Reflect.getMetadata(TTL_METADATA, audited.handler) as unknown).toBe(
      TTL,
    );
  });
});

describe('route-level guard coverage on the authenticated write routes', () => {
  it.each(AUDITED_ROUTES)('$route lists ThrottlerGuard', (audited) => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, audited.handler) as
      | unknown[]
      | undefined;

    // Membership is the invariant. Guard order is not asserted: appending a
    // further guard after `ThrottlerGuard` is a legitimate change.
    expect(guards).toEqual(expect.arrayContaining([ThrottlerGuard]));
  });
});

describe('throttle coverage on the public storefront routes', () => {
  it.each(PUBLIC_ROUTES)(
    '$route carries a $limit/min limit and lists ThrottlerGuard',
    (audited) => {
      expect(
        Reflect.getMetadata(LIMIT_METADATA, audited.handler) as unknown,
      ).toBe(audited.limit);
      expect(
        Reflect.getMetadata(TTL_METADATA, audited.handler) as unknown,
      ).toBe(TTL);

      const guards = Reflect.getMetadata(GUARDS_METADATA, audited.handler) as
        | unknown[]
        | undefined;
      expect(guards).toEqual(expect.arrayContaining([ThrottlerGuard]));

      // Storefront access stays anonymous: the fix adds throttling, not auth.
      expect(guards).not.toContain(JwtAuthGuard);
    },
  );
});

describe('real 429 on the public storefront routes', () => {
  // The route guard reads the real @Throttle metadata off each controller
  // handler. A 429 is the ThrottlerException the global filter maps to
  // `common.too_many_requests` (covered by all-exceptions.filter.spec.ts).
  it.each([PUBLIC_ROUTES[0], PUBLIC_ROUTES[3]])(
    '$route admits 60 requests and rejects the 61st',
    async (audited) => {
      const { routeGuard } = await setup();
      const context = contextFor(audited.handler, audited.classRef);

      for (let attempt = 1; attempt <= audited.limit; attempt += 1) {
        await expect(routeGuard.canActivate(context)).resolves.toBe(true);
      }

      await expect(routeGuard.canActivate(context)).rejects.toThrow(
        ThrottlerException,
      );
    },
  );
});
