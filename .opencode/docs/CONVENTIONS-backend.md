# Backend conventions — `backend/` (NestJS 11 + Fastify)

Delta layer. Root `AGENTS.md` holds the cross-cutting project facts; this file holds the
source-verified rules it omits or states imprecisely. Source wins on conflict.

Reference implementation to imitate: **`src/order/`** (newest, fully layered, best-tested) and
`src/menu/`. Read `src/order/controllers/order.controller.ts` and
`src/order/services/order.service.ts` before writing new backend code.

## Module layout

```
src/<feature>/
  <feature>.module.ts
  controller(s)/        <- menu|inventory use singular `controller/`, order uses `controllers/`
  dto/                  <- class-validator only, no zod
  schemas/              <- removed with the MongoDB cut-over; Prisma schema is backend/prisma
  services/             <- *.service.ts (orchestration) + *.repository.ts (data access)
  <pure-helpers>.ts     <- order/order-status.ts, menu/slug.util.ts live at the feature root
```

- **Do not rename or normalise existing folders.** Half the features are flat
  (`auth/auth.controller.ts`, `user/user.controller.ts`, `admin/admin.service.ts`). Newer work is
  layered. Match the module you are editing.
- `dto/index.ts` barrels exist only in `menu/dto/` and `auth/dto/`. Do not add new barrels.
- `PrismaModule` is global: inject `PrismaService`, never `new PrismaClient()`. A feature module has
  no model registration block; export only what other modules inject.
- Feature modules are imported into `src/app.module.ts` — one owner for that file per change.

## Controllers

- **Routes are `GET /`, `GET /:id`, `POST /create`, `POST /update`, `DELETE /:id`.** Never
  `PUT`/`PATCH`. (CORS now permits them, but no route in the codebase uses them — stay consistent.)
- Guards are **per-route**, never class-level:
  ```ts
  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard)
  ```
- Public routes carry no guard, an explanatory comment, and an explicit generous throttle
  (`@Throttle({ default: { limit: 60, ttl: 60000 } })`).
- `@Roles('admin')` exists in `src/admin/admin.controller.ts` and, since #97,
  `src/audit/controllers/audit.controller.ts` (the admin audit read; `GET /audit/tenant` is
  owner-scoped for `user`/`admin`),
  always above `@UseGuards`.
- Throttling is opt-in, and **both decorators are required**: `@Throttle({...})` metadata *and*
  `@UseGuards(..., ThrottlerGuard)` on the route. `@Throttle` alone enforces nothing — the globally
  registered `ThrottlerSkipGuard` reads a `'throttle'` metadata key that `@nestjs/throttler` v6 never
  writes, so it always returns true and the limit is only applied by a route-level `ThrottlerGuard`.
  Default limit is 5/min. Add both to any new public or auth-adjacent route. (Verified in #96.)
- `ThrottlerGuard` keys its bucket on `req.ip`. `main.ts` builds its adapter via
  `buildFastifyAdapter()` (`src/fastify-options.ts`, #136) with `trustProxy: 1` — exactly the
  single Nginx hop — so behind Nginx each client gets its own bucket. A hop count (not
  `trustProxy: true`) resolves `req.ip` to the entry Nginx appended; the left-most
  `X-Forwarded-For` entry is client-spoofable. Watch the tightest per-client buckets:
  `POST /auth/refresh` 20/min and `POST /user/check-phone` 3/min.
- Identity: `@User() { userId }: payloadType` where `payloadType` carries `userId`, `ownerId?`,
  `phonenumber`, `role` (`user|admin|employee`), optional `capabilities` (employee only) and the
  session/device claims (`sid`/`did`).
- Controllers **forward `userId` and delegate authorization to the service**. Never compare ownership
  in a controller.
- **Return a `Result` from `ResponseFactory`.** The four forms are in use across the controllers:
  ```ts
  return this.results.data(payload);                            // global success message
  return this.results.message(data, 'order.order_created');     // success + message
  return this.results.messageOnly('order.deleted');
  return this.results.paginated(items, q.pageNumber, q.pageSize, total);
  ```
  `ResponseInterceptor` maps them to
  `{ success, data, message, statusCode, meta?, errors? }`. A plain payload, a string and the legacy
  `{ data, message }` pair are still accepted for older routes — **do not add new code in those
  shapes**, and never hand-build `{ success, statusCode }`. The authoritative spec is
  [`docs/05-api/response-contract.md`](../../docs/05-api/response-contract.md).
- **Domain layers throw bare i18n keys, not translated strings.** `AllExceptionsFilter` translates:
  `throw new NotFoundException('menu.menu_not_found')`. (Passing an already-translated string still
  renders identically — `I18nService.t()` returns its input on a missing key — so old throw sites
  keep working; new code uses keys.)
- No Swagger. Do not introduce `@nestjs/swagger`.
- Fastify only: `FastifyReply`, `CustomFastifyRequest`, `@Res({ passthrough: true })`. Never import
  Express types.
- i18n in a controller uses the `@I18n() i18n: I18nContext` parameter decorator; in a
  service/repository inject `I18nService`.

## Service / repository split

- **Repository** = all Prisma access for one aggregate + row→response mapping + file cleanup.
  Pure query layer: `src/order/services/order.repository.ts` throws no HTTP exceptions.
- **Service** = orchestration across repositories, ownership, business rules, response shaping.
- `src/inventory/` still keeps its own service; it injects `PrismaService` directly, the same shape
  the old module had with `@InjectModel`.
- No Mongoose documents, `HydratedDocument`, `Types.ObjectId`, `.lean()`, `.exec()`, `.populate()`
  or `save()`. Prisma rows are plain objects; relations are `include`/`select`.
- **Ownership is a service/repository concern and throws `NotFoundException`, never `Forbidden`.** A
  foreign resource is reported as absent:
  ```ts
  if (!menu || menu.userId !== userId) throw new NotFoundException(this.i18n.t('menu.menu_not_found'));
  ```
- Errors: Nest HTTP exceptions carrying an **i18n key** — `NotFound`, `BadRequest`, `Conflict`,
  `Unauthorized`. `InternalServerErrorException` only in `UploadService.saveFile`. Pure domain layers
  (`fifo.service.ts`, `unit-conversion.service.ts`) throw plain `Error` subclasses that the caller
  translates into a `BadRequestException`.
- Concurrency: allocate sequences with an atomic `update`/`upsert` (or `$transaction`); multi-row
  invariants (order + stock debit, inventory FIFO, subscription + user plan) run in
  `prisma.$transaction(async (tx) => ...)`. Never open a second transaction inside one.
- Caching (`@Inject(CACHE_MANAGER)`) is for **short-lived operational state only**: auth/OTP/session
  keys (`otp:<phone>`, `refresh:<userId>:<sessionId>`, `refresh-prev:<userId>:<sessionId>` rotation
  grace, `bl_access:<token>`, `bl_user:<userId>`), assistant context, order-summary caches, and
  scheduler dedupe claims (subscription reminder, pending-order expiry, expiry alert). Do not add
  read-through caching of business data.

## DTOs

- `class-validator` + `class-transformer` only. **No zod in the backend.**
- The global pipe is `whitelist + forbidNonWhitelisted + transform`, so DTOs must be **exact** — an
  undeclared field is a 400.
- **Every numeric input needs `@Type(() => Number)`.** Query strings and multipart fields arrive as
  strings:
  ```ts
  @IsOptional() @IsInt() @Min(1) @Type(() => Number) page?: number;
  ```
- Multipart string→boolean needs `@Transform`: `@Transform(({ value }) => value === true || value === 'true')`.
- `@IsOptional()` + `?:` for optional fields. Never pair `@IsOptional()` with `@IsNotEmpty()`.
- **No TypeScript `enum`s anywhere.** The pattern is a const array + derived union, shared by DTO
  (`@IsIn`, cast to `string[]`) and schema (`enum:`):
  ```ts
  export const ORDER_STATUSES = ['pending', 'confirmed', ...] as const;
  export type OrderStatus = (typeof ORDER_STATUSES)[number];
  ```
- Nested objects: `@ValidateNested({ each: true })` + `@Type(() => NestedDto)`.
- Update DTOs carry their target id (`UpdateMenuDto.id`, `ChangeStatusDto.orderId`).
- Files: `create-<x>.dto.ts`, `update-<x>.dto.ts`, `list-<x>.dto.ts`. Add a short TSDoc on any field
  whose unit or sign convention is not obvious — the existing DTOs do this and it is expected.
- Name new i18n keys flat + snake_case and add them to **both** `src/i18n/fa/<ns>.json` and
  `src/i18n/en/<ns>.json`. The parity + catalogue specs (`src/i18n/i18n-parity.spec.ts`,
  `src/i18n/i18n-catalog.spec.ts`) enforce this. `fa` is the source of truth and uses full Persian
  sentences with a trailing `.`.
- **Validation messages are keys, not sentences** (`response-contract.md` §4.3):
  `@Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })`. A bare key with no `.` is a bug — never a
  raw English sentence. The parity + catalogue specs (`src/i18n/i18n-parity.spec.ts`,
  `src/i18n/i18n-catalog.spec.ts`) catch missing and mistyped keys; **run them** when you touch DTOs.
- **Query/list DTOs extend `PaginationQueryDto`** (`src/common/dto/pagination.dto.ts`), which owns
  `page`/`limit` (`@IsInt @Min(1) @Max(100) @Type(() => Number)`) and the `pageNumber`/`pageSize`
  getters. Bounds belong in the DTO, never in the controller (`Math.min(query.days, 365)` in a
  controller is a bug — move it into `@Max(365)`).

## Schema / database

- `backend/prisma/schema.prisma` is the single schema; `backend/prisma/migrations/` is the only
  schema history. New code never adds a `schemas/*.schema.ts` file.
- Tenant-owned roots carry a real `userId`/`ownerId` FK with `onDelete: Cascade`.
  `menu`/`category`/`item` have no owner column — ownership comes through the relation.
- Embedded arrays are child tables with an explicit `sortOrder`; localisation rows are
  `menu_translations` / `category_translations` / `item_translations` with one row per language.
  Resolution stays in `menu/localize.util.ts` and `menu/menu-languages.ts`.
- Indexes and unique constraints live in the schema (`@@index`, `@@unique`). Order history is
  `{ userId, status, createdAt desc }`; the feed also has `{ userId, updatedAt desc }`.
- Secrets: the `password` column is excluded with `omit: { password: true }` on every read except
  login; hashing is an explicit service write (`bcrypt.hash`), never a model hook.
- **Snapshots and ledgers are immutable.** `nameSnapshot`, `unitPriceSnapshot`, `balanceAfter`,
  `RecipeVersion` rows: corrections are new rows, never updates. Keep the TSDoc that says so.
- Soft delete exists for `InventoryItem.isDeleted` and `Customer.deletedAt`; every read filters
  it. Menu entities hard-delete and cascade.
- A migration is added only by the lead (`prisma migrate dev --name …` on a laptop; the container
  runs `prisma migrate deploy`). A hand-written migration is SQL only and idempotency is not
  assumed — the runner applies it once.

## Uploads

- Route decorator `@UploadForm('./uploads/<entity-tree>')`. The interceptor writes files, coerces
  multipart fields, replaces `req.body` so the global `ValidationPipe` still applies, and deletes
  uploaded files if the handler throws.
- `UploadService` allow-lists `image/jpeg|png|webp`, caps at 5 MB, checks dimensions (100–6000),
  resizes the long side to 1600 with sharp, and names files `${randomUUID()}${ext}` — the client
  filename is never used.
- Stored values are repo-relative (`./uploads/menus/...`). Frontend builds URLs as
  `NEXT_PUBLIC_API_URL + "/" + path`.
- Replacing an image means deleting the old file (`FileService.deleteFile`) in the same repository
  method, following the existing `path.join(__dirname, '../../../', existing.image)` idiom.

## Tests (mandatory — colocated `*.spec.ts`)

TDD is the project norm: **write the spec first, watch it fail, then implement.**

The house style is manual construction, not `Test.createTestingModule` (only the legacy scaffold specs
use it). Copy `src/order/services/order.service.spec.ts`:

```ts
function setup() {
  const orderRepository = { create: jest.fn(), findById: jest.fn(), /* ... */ };
  const i18n = { t: jest.fn((key: string) => key) };
  const service = new OrderService(orderRepository as never, i18n as never);
  return { service, orderRepository };
}
```

Rules:
- `setup()` returns the service plus every mock, called inside each `it` (use `beforeEach` only when
  state must persist across tests).
- Dependencies are cast `as never`; DTO literals too. i18n mock is `{ t: jest.fn((k) => k) }` so
  assertions compare raw keys — or `t: (k) => k.replace(/_/g, ' ')` when asserting rendered text.
- Use `randomUUID()` for ids. Mock `PrismaService` as a plain object with only the delegates the
  unit uses (`{ user: { findUnique: jest.fn() } } as never`); Prisma rows are plain objects.
- `describe('<ClassName>')` → `describe('<methodName>')` → `it()` phrased as **the rule**, not the
  mechanics: `it('rejects the whole order when stock is infeasible (no partial order)', ...)`.
- **Negative assertions are mandatory.** After a rejected call, assert nothing was persisted:
  `expect(repo.create).not.toHaveBeenCalled()`.
- Assert the *absence* of work too (`expect(menuRepository.findMenuBySlug).not.toHaveBeenCalled()`)
  when a rule says a call must not happen.
- Fixtures may be Persian (`'برگر'`) or English (`'Flour'`) as the surrounding suite already does.
- Inline `//` comments explain the arithmetic or the *why*.
- Pure-function specs import the function directly (`order-status.spec.ts`, `slug.util.spec.ts`).
- Single spec (host has no Node): `./scripts/backend-node.sh npx jest src/order/services/order.service.spec.ts`.
- **Every new file under `src/common/` carries a colocated spec.** The cross-cutting layer is the one
  place a mistake breaks all 138 routes. `ResponseInterceptor`, `AllExceptionsFilter`, the validation
  pipe, the throttle skip guard, the redis guard, the envelope/result helpers and both i18n specs now
  have coverage; keep it that way when you add a component.

## Invariants worth protecting (existing tests already assert these)

- Order status machine (`order/order-status.ts`): only the listed transitions; `completed` and
  `cancelled` are terminal; a customer may only cancel from `pending`/`confirmed`.
- Orders are never partially created — stock feasibility is checked before any write.
- Price/name snapshots are frozen at creation; reading an order never re-reads the menu.
- Inventory is consumed exactly once, only on `pending → confirmed`.
- FIFO is strictly by `receivedAt`; expiry never reorders; cost comes from the batches consumed
  (never last-price, never average).
- All stock is stored in base units (g/ml/pcs); `currentStock` is never written outside the
  inventory service; one `InventoryTransaction` per affected batch sharing one `groupId`.
- Refresh tokens are stored as SHA-256 fingerprints, one per device session (`refresh:<userId>:<sessionId>`, session id = refresh `jti`, stable across rotations, unique per issuance via `nonce`); reuse after rotation revokes only that session, and the just-rotated-out fingerprint stays valid for a 30s grace window so concurrent retries do not read as theft.

## Verify

```bash
cd backend && npm run lint          # eslint --fix + prettier (it rewrites files)
cd backend && npm test             # jest, rootDir src
cd backend && npm run build
```

`npm run lint` **mutates files** (`--fix`). For read-only verification use
`npx eslint "{src,apps,libs,test}/**/*.ts"` without `--fix`.