# CONVENTIONS — PostgreSQL / Prisma

Read this with the root `AGENTS.md` and the module you are editing. It is the
detail behind the database migration; the source is still the truth.

## 1. The client

- `PrismaService` (`src/prisma/prisma.service.ts`) is the **only** PostgreSQL
  client. Inject it; never call `new PrismaClient()` in a module or a script.
- `PrismaModule` is `@Global()`. Delete the module's `MongooseModule.forFeature`
  block; do not add `PrismaModule` to the module imports.
- Prisma 7 is CJS-generated into `src/generated/prisma` (gitignored). Run
  `npm run prisma:generate` after a schema pull; `prebuild`/`pretest` do it
  automatically.

## 2. Ids

- Every id is a UUID string (`String @db.Uuid`). There are no ObjectIds.
- Route params are validated with `@IsUUID('all')` (400 on malformed).
- A well-formed but unknown id is **404**, never a 500: use
  `toUuidOrNull()` / `isUuid()` from `src/common/utils/uuid.ts` before a query
  when the old code used `Types.ObjectId.isValid`.
- Ownership filters are part of the `where` clause (`{ id, userId }`), never a
  read followed by a separate check. Another tenant's row is 404.

## 3. The wire

- The API must keep its existing shape, including `_id` on root objects.
  Use `withWireId` / `withWireIds` (`src/common/utils/wire.ts`) at the return
  boundary. Nested children keep the names the old serializer produced.
- Do not rename a field, change a status code, or add a required response field
  in a database migration. The clients are not being changed.
- Unique collisions: use `isUniqueViolation` / `uniqueViolationTargets`
  (`src/common/prisma/prisma-errors.ts`) and throw the same i18n key the module
  already used (`user.email_already_exists`, …). Never let P2002 surface as 500.
- Prisma's `P2025` (record not found) maps to the module's existing 404 key.

## 4. Queries

- Relations replace `populate`: `include` / `select` in the same query.
  `include` only the fields the response needs; never a whole graph.
- Embedded arrays are child tables. Preserve order with `sortOrder`.
  Write them in one nested `create`/`update` (Prisma wraps it in a
  transaction), or in `$transaction` when two aggregates are involved.
- Multi-write invariants (inventory FIFO, order + stock debit, subscription +
  user plan) run inside `prisma.$transaction(async (tx) => …)`. Pass `tx` down;
  never open a second transaction inside.
- Aggregations: `aggregate` / `groupBy` when they express it; otherwise
  `$queryRaw` with template parameters. **Never** interpolate SQL.
- `createdAt` / `updatedAt` are maintained by Prisma. Do not set them by hand
  except when copying a value that is part of the business record.
- Money is `Int` in the app's display unit (Toman - `frontend/src/libs/price.ts` appends
  «تومان» with no conversion anywhere); per-base-unit costs and quantities are `Float`.
  Do not round a quantity to an integer.

## 5. Models vs services

- Schema file (`prisma/schema.prisma`) is owned by the lead. Do **not** edit it.
  If a field is genuinely missing, stop and report the exact need.
- No Mongoose documents, `HydratedDocument`, `Types.ObjectId`, `.lean()`,
  `.exec()`, `.populate()`, `save()`, `toObject()` or schema hooks.
- Password hashing moves out of the model hooks into the service that writes
  the password (`bcrypt.hash`), and `comparePassword` becomes a service call.
- A service that used a Mongoose document must return a plain object that
  matches the old response. Check the existing spec's expected shape first.

## 6. Tests

- Jest, colocated, `setup()` + `as never`, negative assertions after a reject.
- Mock `PrismaService` as a plain object with only the delegates the unit uses:
  `{ user: { findUnique: jest.fn() } } as never`. No `getModelToken`.
- Repository specs assert the Prisma call (`where`, `include`, `data`) and the
  mapping, not SQL.
- A test that passed against Mongoose mocks proves nothing after the swap;
  rewrite it against the Prisma delegate.
- Run the narrow spec first, then the module's specs, then the package gate.

## 7. Gates

```bash
cd backend
npx eslint "{src,apps,libs,test}/**/*.ts"   # read-only
npm test
npm run build
```

Do not weaken a test, skip a spec, or add `any`/`eslint-disable` to get green.
