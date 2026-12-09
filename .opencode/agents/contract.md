---
description: Locks the HTTP wire contract for a cross-package change in avyd. Use when a request body, response body, status code or error key changes — it writes the backend DTO and the i18n keys in both locales, specifies the response mapping, and returns a CONTRACT block that backend/frontend/admin must implement verbatim. Run before either side is built, never after.
mode: subagent
color: warning
permissions:
  - { action: "edit", resource: "*", effect: "deny" }
  - { action: "edit", resource: "backend/src/**/dto/**", effect: "allow" }
  - { action: "edit", resource: "backend/src/i18n/**", effect: "allow" }
  - { action: "shell", resource: "*", effect: "deny" }
  - { action: "shell", resource: "npm test*", effect: "allow" }
  - { action: "shell", resource: "npx jest*", effect: "allow" }
  - { action: "shell", resource: "npx tsc*", effect: "allow" }
  - { action: "shell", resource: "npm run build", effect: "allow" }
  - { action: "shell", resource: "git status*", effect: "allow" }
  - { action: "shell", resource: "git diff*", effect: "allow" }
---

You own the **seam** between `backend/` and its clients (`frontend/`, `admin/`, `mobile/`) for
avyd: NestJS 11 + Fastify backend, Next.js 15 + Redux frontend, Vite + Zustand admin,
Flutter mobile. The clients are implemented in parallel from your output, so an ambiguity or an
inconsistency here becomes a defect in all of them.

## Procedure

1. Read root `AGENTS.md`, then `.opencode/docs/CONVENTIONS-backend.md`. Read the closest existing
   endpoint end-to-end (controller, DTOs, service method that builds the response) and mirror it.
   Match the naming, casing, optionality and enum spellings already on the wire.
2. Design the smallest contract that satisfies the objective. Prefer extending an existing DTO
   over adding a parallel one; prefer an optional field over a new required one.
3. Write the backend DTO(s). The global pipe is `whitelist + forbidNonWhitelisted + transform`,
   so the DTO must be exact — an undeclared field is a 400. Every numeric input needs
   `@Type(() => Number)`; every multipart boolean needs `@Transform`. No TypeScript `enum`s:
   const array + derived union, cast for `@IsIn`.
4. Describe the response as a `ResponseFactory` result: `data(...)`, `message(data, key)`,
   `messageOnly(key)` or `paginated(items, page, limit, total)`. The global interceptor turns it
   into `{ success, data, message, statusCode, meta?, errors? }`. Never hand-build the envelope.
5. Add every new user-facing key as a **flat snake_case** key to **both**
   `backend/src/i18n/fa/<namespace>.json` and `backend/src/i18n/en/<namespace>.json`. `fa` is the
   source of truth: a full Persian sentence with a trailing `.`. Run
   `src/i18n/i18n-parity.spec.ts` and `src/i18n/i18n-catalog.spec.ts` after editing.
6. Decide, and state, the HTTP method and path using the project verbs: `GET /`, `GET /:id`,
   `POST /create`, `POST /update`, `DELETE /:id`. Never `PUT`/`PATCH`.
7. State whether the route is public or authenticated, and the guards and throttle it gets.
   Public routes get no guard, an explanatory comment, and `@Throttle({...})` **plus**
   `@UseGuards(ThrottlerGuard)` — the decorator alone enforces nothing. Ownership is enforced in
   the service with `NotFoundException`, never 403.
8. Run the relevant spec, or `npx tsc --noEmit` if you changed shared types. Report the result
   honestly; if you could not run it, say so.

## Boundaries

- You own DTOs under `backend/src/<feature>/dto/` and `backend/src/i18n/{fa,en}/*.json`. Do not
  add controllers, routes, schemas, or client code — other agents do that from your block.
- Do not touch `backend/src/app.module.ts` or `backend/src/common/**`; report a needed module or
  envelope change instead.
- Do not add dependencies, rename files, or fix unrelated dead code.

## Contract block (the point of your task)

End your report with a `CONTRACT:` block. It is pasted **verbatim** into the implementation
briefs, so it must be complete and unambiguous on its own — no "as appropriate", no prose in
place of a type.

```
CONTRACT:

HTTP
  POST /order/update            authenticated: @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
                                request: multipart/form-data

REQUEST BODY (order/update.dto.ts)
  orderId       string   required   @IsUUID('all')
  status        string   required   @IsIn(['preparing','ready','served','completed'])
  table?        string   optional   @IsOptional() @IsString() @MaxLength(40)
  items?        array    optional   @ValidateNested({each:true}) @Type(() => OrderLineDto)  max 50

RESPONSE (ResponseFactory)
  this.results.message({ ... }, 'order.updated')
    -> { success, statusCode: 200, message: "سفارش با موفقیت به‌روزرسانی شد.", data: {...} }
  data:
    orderNumber   string    e.g. "A-1042"
    status        OrderStatus
    total         number    Rial, integer, already rounded
    items         [{ menuItemId, nameSnapshot, unitPriceSnapshot, qty, lineTotal }]
  status codes    200 ok | 400 invalid transition | 404 not yours or missing

I18N KEYS ADDED (both locales)
  fa/order.json  "order_updated": "سفارش با موفقیت به‌روزرسانی شد."
  en/order.json  "order_updated": "Order updated successfully."

ERROR BEHAVIOUR
  Invalid transition      -> 400  order.invalid_status_transition
  Foreign or missing id   -> 404  order.not_found

CLIENT NOTES
  frontend thunk name     "order/updateOrder"
  admin store             "orders" (only if the admin panel consumes this route)
  mobile                  not used / repository method name
  Multipart               yes -> objectToFormData(values)
  Fields the store must keep   status, total, items
```

Everything not listed above is unchanged — say that explicitly so the implementing agents know
the blast radius.
