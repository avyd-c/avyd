# Assistant tools & conversation contract

The locked HTTP wire for `backend/src/assistant/`. Authoritative for the backend, the
web app and the Flutter app: when one of the three disagrees with this file, this file wins
and the code is wrong.

The DTOs are already written — `execute-assistant.dto.ts` carries every tool's JSON Schema in
its TSDoc, `conversation-assistant.dto.ts` carries the conversation shapes, and
`i18n/{fa,en}/assistant.json` carry the assistant keys. This document is the prose that
those files do not state.

## 1. The original 15 tools (§9 lists the expansion to 58)

`ASSISTANT_TOOLS` in `execute-assistant.dto.ts` is the single source of truth, in this order:

| # | tool | kind |
| --- | --- | --- |
| 1 | `sales_report` | read |
| 2 | `stock_audit` | read |
| 3 | `customer_insight` | read |
| 4 | `inventory_search` | read |
| 5 | `recipe_lookup` | read |
| 6 | `theme_suggest` | read |
| 7 | `menu_engineering` | read |
| 8 | `price_update` | write |
| 9 | `menu_item` | write |
| 10 | `menu_create` | write |
| 11 | `category_create` | write |
| 12 | `theme_apply` | write |
| 13 | `inventory_create` | write |
| 14 | `stock_in` | write |
| 15 | `stock_adjust` | write |

`ASSISTANT_EXECUTABLE_TOOLS` is the eight writing tools, same relative order. A read tool named
on `POST /assistant/execute` is `400 assistant.invalid_tool`.

Every upstream schema sets `additionalProperties: false`. A tool with no required key omits
`required` entirely. Defaults the model is not asked for: `days` = 7 for `sales_report`,
30 for `customer_insight`, 30 for `menu_engineering`. Since W0-05 both tools also accept optional string `from` / `to`
(local dates, `YYYY-MM-DD`); when either is present it wins over `days`, and an inverted or
unparsable range is `400 reports.invalid_range`. `theme` is `MENU_THEMES` (`classic`,
`midnight`, `garden`, `ocean`, `blossom`, `sunset`) — imported from `src/menu/menu-themes.ts`,
never redeclared.
`direction` is `PRICE_DIRECTIONS` (`increase`, `decrease`), which stays in `assistant-tools.ts`.

Units are free text everywhere (`kg`, `g`, `lit`, `عدد`): the inventory module derives the unit
type and base unit server-side, and the assistant never guesses one. `unitPrice` on `stock_in`
is per ONE `unit`, not per base unit. `delta` on `stock_adjust` is signed — positive adds,
negative removes.

### Name arguments (W0-11)

The model may name a target instead of guessing a UUID. `price_update` accepts `itemName`
and `categoryName`; `menu_item` accepts `categoryName`; `category_create` / `theme_apply`
accept `menuName`; `stock_in` / `stock_adjust` accept `itemName`; `recipe_lookup` accepts
`itemName` instead of `menuItemId`. A name is matched exactly (trimmed, case-insensitive,
whitespace-normalised) against rows the owner holds, resolved to an id **before** the draft
is returned, and removed from the echoed `args`:

| condition | result |
| --- | --- |
| no owned row with that name | `404 assistant.target_not_found` |
| several owned rows with that name | `200` with a `clarification` block (`assistant.ambiguous_target` text, up to five `{ id, label, hint? }` options, ۵ دقیقه اعتبار) and **no** proposal/write |
| more than 20 resolved targets | `400 assistant.too_many_targets` |

An id that belongs to another tenant is still `404` (`menu.item_not_found` /
`inventory.item_not_found`) at the tool that uses it.

### Tool-level errors

| condition | result |
| --- | --- |
| unknown or hallucinated tool name | `400 assistant.invalid_tool` |
| args violating the schema, including an unknown key, wrong type, blank string or missing required key | `400 assistant.invalid_tool_args` |
| a read tool named on `/execute` | `400 assistant.invalid_tool` |
| `confirmation !== true` | `400 assistant.confirmation_required` |
| `sales_report` / `customer_insight` range inverted or unparsable | `400 reports.invalid_range` |
| a tool blocked by the owner's plan | `200` with prose `assistant.tool_not_available_on_plan`, no card — never a 403 for the whole question |

## 2. The `recipe` sub-object — two shapes, one per direction

### 2a. Propose direction — what the model emits inside `menu_item.args`

```
recipe?: {
  suggested: boolean,
  reason: string,                        // maxLength 300, ONE Persian sentence
  ingredients: Array<{                   // 1..20 entries
    name: string,                        // maxLength 120
    qty: number,
    unit: string
  }>
}
```

`TOOL_SPECS` publishes exactly this to the model, nested inline (no `$ref`).

### 2b. Execute direction — what the client echoes back after the owner ticks the boxes

```
recipe?: {
  create: boolean,
  ingredients: Array<{
    name: string,
    qty: number,
    unit: string,
    inventoryItemId?: string,            // present IFF resolved at propose time
    createIfMissing: boolean             // present ONLY when inventoryItemId is absent
  }>
}
```

| rule | enforcement |
| --- | --- |
| `create` and `ingredients` required | 400 |
| `ingredients` 1..20 entries | 400 |
| per entry `name`, `qty`, `unit` required | 400 |
| `inventoryItemId` present → `createIfMissing` MUST be absent | 400 |
| `inventoryItemId` absent → `createIfMissing` required and boolean | 400 |
| unknown key at any depth | 400 |
| `create === false` → the array is validated, never acted on | — |

**Two validators, not one.**

- `validateToolArgs(tool, args)` — exists today, signature unchanged. Accepts the 2a **propose**
  shapes only. It must NOT accept `create`, `inventoryItemId` or `createIfMissing`: the model
  never sees those keys, and accepting them would let a model skip the owner's confirmation by
  emitting an execute-shaped payload itself.
- `validateExecuteArgs(tool, args)` — new, same signature and same return contract (the
  caller's own object, not a copy). Accepts the 2b **execute** shapes only. For every other tool
  it is `validateToolArgs` unchanged. Throws `BadRequestException('assistant.invalid_tool_args')`
  on any violation, at any depth.

## 3. Resolved recipe block on the action draft

`AssistantActionDraft` is `{ actionId, tool, title, description, changes, args, risk, expiresAt }`
plus two optional fields:

```
risk: 1 | 2 | 3,
expiresAt: string,                  // ISO-8601, propose time + 5 minutes
confirmationText?: string,          // only when risk === 3; fixed «تأیید می‌کنم»
recipe?: {
  suggested: boolean,
  reason: string,
  ingredients: Array<{
    name: string,
    qty: number,
    unit: string,
    matched: boolean,
    inventoryItemId: string | null,   // null, never omitted, never '' when unmatched
    currentStock: number,             // 0 when unmatched
    baseUnit: string,                 // '' when unmatched
    unitPrice: number                 // 0 when unmatched
  }>
}
```

Every write draft carries `risk` and `expiresAt`; `confirmationText` exists only on a `risk: 3`
proposal. `stock_adjust` is risk 3 when `delta < 0` and risk 2 otherwise. Drafts stored before
these fields existed carry none of them; a client must treat such a proposal as legacy, the same
way it treats one without `actionId`.

`recipe` is present on the draft IFF the proposal carried `args.recipe`. `reason` and the array
pass through as the model wrote them.

`actionId` is a server-generated UUID attached to every write proposal and stored inside the
proposal turn's `action`. A client MUST send it back on `POST /assistant/execute`; it is the
idempotency key described in §6. Proposals stored before this field existed have none and can
only execute once through the legacy path.

`menu_item`'s `changes` array gains exactly ONE row, appended LAST after the existing name /
price / category rows:

| label | `to` |
| --- | --- |
| «رسپی» | «ایجاد می‌شود» when `recipe.create === true`, otherwise «ایجاد نمی‌شود» |

`from` is absent on that row — there is no "before" for a recipe. Label strings live in the
assistant's own `LABEL` table in `assistant-tools.ts`, never in i18n.

`price_update`'s `changes` array may carry ONE extra row per item, right after its price row:

| label | `from` | `to` |
| --- | --- | --- |
| «حاشیه سود <item name>» | margin percent at the current price | margin percent at the proposed price |

Both values are percentages (`"65.2%"`) computed from the item's recorded recipe cost, while the
price row's `from` / `to` stay Toman amounts. An item with no recipe (unknown cost) has no margin
row, and a plan without the orders feature degrades to no margin rows rather than failing the
proposal.

## 4. Propose-time resolution (tool `menu_item`)

1. Load the owner's inventory items once, excluding soft-deleted / inactive rows.
2. Match each ingredient `name` case-insensitively against the TRIMMED stored name — one pass
   over the loaded list, never a query per ingredient.
3. Fill the §3 block per ingredient, in array order.
4. A name that matches nothing is NOT an error and is NOT rejected: `matched: false`,
   `inventoryItemId: null`. The owner then decides whether it gets created.
5. The draft's `args` is the propose payload **echoed verbatim**. It is NOT rewritten into the
   execute shape server-side — the client transforms it after the owner ticks the boxes.

## 5. Execute-time recipe algorithm (tool `menu_item`)

1. If `args.recipe` is absent, or `args.recipe.create === false`, create the item only and stop.
2. Otherwise, for each ingredient **in array order**:
   1. `inventoryItemId` present → use it (the inventory service re-verifies ownership; a
      foreign id is `404 assistant.inventory_item_not_found`).
   2. else `createIfMissing === true` → `InventoryService.createItem(userId, { name, unit,
      description? })`, use the returned id.
   3. else → `BadRequestException('assistant.recipe_ingredient_missing')`, thrown **before**
      `upsertRecipe`, so no recipe row is written for a rejected list.
3. `RecipeService.upsertRecipe(userId, { menuItemId, ingredients: [{ inventoryItemId, qty,
   unit }], notes })` — one call, after the item exists, ids in the same order.
4. The recipe step is strictly AFTER the item (a recipe has no meaning without a `menuItemId`).
   `upsertRecipe` is called at most once, with the complete list, never a partial one.
5. The response is additive since W0-04 — see §5a. The envelope message is
   `assistant.action_executed` only when `ok === true`; a partial write uses
   `assistant.action_partial`.

## 5a. W0-04 — atomicity, post-verify, Audit and the execute response

`price_update` no longer writes through a repository loop. `MenuService.repriceItems(userId,
rows)` first proves **every** target id belongs to the owner in one scoped read (collecting the
menus' slugs), then applies all price updates in one `prisma.$transaction`, then re-reads the
owner's rows and compares every stored price. A foreign id in the middle, a mid-transaction
driver error, or a post-read mismatch therefore leaves **no** price changed and never returns a
success. Caches (`menu:public:ver:<slug>` and `assistant:ctx:<userId>`) are retired only after the
verified write, one per distinct slug. `menu_item` and other menu writes go through
`MenuService.createItemCore` / the other public service methods, never through a repository.

Every confirmed write records one `AuditLog` row per changed entity with
`source = 'assistant'`, `requestId` (one UUID per `/assistant/execute` call),
`conversationId`, `actionId`, and `details.before` / `details.after`. Action codes are
`assistant.<tool>` plus `assistant.recipe_upsert`; target types are `item`, `menu`, `category`,
`inventory` or `assistant`. `price_update` writes one row per repriced item; a successful
`menu_item` writes two rows (item + recipe). `conversationId` is a plain column with **no**
foreign key — deleting a conversation never deletes its audit trail. An audit outage after a
committed write propagates the error but does not release the proposal, because the change stands.

`POST /assistant/execute` `data` gains these fields (all other fields unchanged):

```
ok              boolean
message         string
conversationId  string
requestId       string                              UUID generated per call
auditId         string                              id of the FIRST AuditLog row written
result          { tool: string, verifiedAt: string ISO, before?, after? }
partial?        { step: string, itemId?: string }   present ONLY when ok === false
replayed?       true                                 fresh executions omit it
```

- `verifiedAt` is always present, including on a partial write.
- `partial` is the W0-04 shape for "item created, recipe step failed": `ok: false`,
  `partial.step = 'recipe'`, `partial.itemId = <created item id>`, one audit row for the item,
  no audit row for the recipe, and the stored proposal stays `applied` (claimed) — a retry cannot
  duplicate the item. The envelope message is `assistant.action_partial`.
- A replay (`replayed: true`) writes nothing: it is exactly
  `{ ok, message, conversationId, replayed }` — `auditId`, `requestId`, `result` and `partial`
  are **absent**, never null.
- A post-write re-read that disagrees with the requested value throws
  `500 assistant.post_verify_failed`; it is never reported as `ok: true`. Because the write has
  already committed, its audit rows are still recorded and the proposal stays claimed — a retry
  replays the original execution instead of writing the change twice — a repeat of that
  `actionId` therefore answers `200 { ok: true, replayed: true }`, not another 500.
  `repriceItems` reports a failed proof as `verified: false` on the returned rows; the 500 is
  raised by `/execute` on the failing call only.
- New i18n keys: `action_partial`, `post_verify_failed` (both locales, flat snake_case).

## 5b. W0-05 — one set of analytics numbers

The three analytic read tools no longer walk orders or the pantry themselves. They call
`ReportsService` once each and map its result onto the same `AssistantReport` card:

| tool | single reports call | card mapping |
| --- | --- | --- |
| `sales_report` | `getOverview(ownerId, { from, to, include: ['sales', 'breakdowns'] })` | `revenue` is **Σ `sales.trend.points[].revenue`**, never the all-time `sales.summary.revenue.total`; top items come from `breakdowns.topItems` |
| `customer_insight` | `getCustomerInsight(ownerId, { from, to })` | active / returning customers and top spenders are the reports module's pure aggregation over two adjacent owner-scoped windows |
| `stock_audit` | `getOverview(ownerId, { include: ['inventory'] })` | pantry value, alerts and `itemCount` from the `inventory` section |

`days` is turned into whole LOCAL calendar days ending today (`days=7` is seven dates, not
168 hours); explicit `from`/`to` are passed through and validated by `ReportsService`, and
the card's `period` prints the same local dates. Known limit inherited from
`GET /reports/overview`: `sales.trend` is anchored to today, so a historical `from`/`to`
narrows `breakdowns.topItems` but not the trend/revenue — a past range can show two windows
in one card. Fixing that needs `OrderService.getTrend` to accept an explicit end day, which
is outside W0-05. Every report card — including the other three non-analytic reads — now
carries `generatedAt`, an ISO 8601 timestamp of when its numbers were computed. Clients that
read `title` / `period` / `metrics` / `rows` / `footer` by name ignore the additive key. No
new i18n keys (inverted ranges reuse `reports.invalid_range` from both locales); no migration.

## 5c. W0-06 — honest windows and truncation

`AssistantReport` gained two **additive** keys: `truncated?: boolean` and `totalRows?: number`.
Neither is ever sent as `undefined`; a non-truncated card has no such key. A truncated card
also prints a footer of the form «فقط N ردیف از M نمایش داده شد.»

- `inventory_search` no longer caps at 100 rows. It walks every page of `listItems` until the
  reported `total` is reached; only a short read sets `truncated` / `totalRows`.
- `sales_report` / `customer_insight` pass the requested `days` alongside the days the
  reports module actually covered (reports clamps a trend to 30 days). When the read covered
  less than requested, the card is marked truncated and its `period` names only the covered
  days — it never claims the whole requested period.
- Revenue still comes only from bounded reports aggregates, never from a paginated sample.

## 6. Conversation routes

All four sit on `@Controller('/assistant')`, take identity from `@User() { userId }: payloadType`
and use `@UseGuards(JwtAuthGuard, RolesGuard)`. Both decorators are required wherever a throttle
appears — `@Throttle` alone enforces nothing. No route is public. A foreign conversation is a
`404`, never a `403`.

| method | path | throttle | returns |
| --- | --- | --- | --- |
| GET | `/assistant/conversations` | none | `results.paginated(summaries, pageNumber, pageSize, total)` |
| POST | `/assistant/conversations` | `20/min` + `ThrottlerGuard` | `results.data(AssistantConversationResponse)` with `messages: []` |
| GET | `/assistant/conversations/:id` | none | `results.data(AssistantConversationResponse)` |
| DELETE | `/assistant/conversations/:id` | `20/min` + `ThrottlerGuard` | `results.message({ deleted: true }, 'assistant.conversation_deleted')` |

Shapes (`conversation-assistant.dto.ts`):

```
AssistantConversationSummaryResponse { id, title, messageCount, createdAt, updatedAt }
AssistantConversationResponse         extends summary + { messages: AssistantTurnResponse[] }
AssistantTurnResponse                 { role, text, createdAt, report?, action?, actionStatus? }
```

- `createdAt` / `updatedAt` are ISO-8601 strings, never a `Date`, never epoch millis.
- `messages[]` is OLDEST turn first — the order the next `/message` call replays.
- `messageCount` counts stored TURNS, not exchanges. A client must not divide by two.
- `POST /assistant/conversations` reads no body, so there is no `@Body()` on it.
- `actionStatus` is `'executing' | 'applied' | 'dismissed'` and is **absent while
  the draft is undecided** — absence is pending, so an undecided draft is stored
  exactly as it was proposed. `executing` is an in-flight claim, not a decision:
  a committed write changes it to `applied`, a failed write returns it to
  absence, and a claim older than 15 minutes is released on startup. A client
  MUST treat `applied`/`dismissed` as decided and must not offer the confirm
  button; `executing` stays confirmable but a repeat execute gets
  `409 assistant.action_in_progress` until the first write settles. It lives
  beside `action`, not inside it, because the draft as proposed carries no
  outcome. Without it a reloaded conversation re-offers «تأیید و اجرا» for a
  change that was already applied, which is how an owner double-prices their own
  menu.

`POST /assistant/execute` takes `actionId: string` (UUID), alongside
`tool` / `args` / `confirmation` / `conversationId`. It names the proposal turn the client is
confirming. Since W0-03 it is **required**; only the operator flag
`ASSISTANT_LEGACY_EXECUTE=true` restores the pre-binding path during rollout. For a `risk: 3`
proposal the request must also carry `confirmationText`, the exact phrase from the draft.

| request | result |
| --- | --- |
| `actionId` omitted (default config) | `400 assistant.action_required` |
| `actionId` omitted, legacy flag on | legacy path: the write runs, a result turn is appended and marked `applied` |
| `actionId` matches a pending proposal turn | binding checks pass, the turn is claimed atomically (`actionStatus: null → executing`) and the write runs once; only after the write commits is the turn `applied` |
| `actionId` matches a proposal already applied or dismissed | `200` `{ ok: true, message, conversationId, replayed: true }` — no write and no new turn |
| `actionId` matches a proposal whose write is still executing | `409 assistant.action_in_progress` — no write, no replay, no new turn |
| a concurrent confirmation loses the claim | the re-read decides: `applied`/`dismissed` → the replay answer, otherwise `409 assistant.action_in_progress` (legacy mode keeps the old success answer) |
| `actionId` is not a proposal in that conversation for that tool | `400 assistant.action_not_found` |
| args differ from the proposal (recipe excluded), or a recipe ingredient is added/changed | `400 assistant.proposal_mismatch` |
| the proposal is older than five minutes | `400 assistant.proposal_expired` |
| `risk: 3` without the exact phrase | `400 assistant.confirmation_text_required` |

The proposal turn stores `argsHash` (sha256 of stable-stringified args **without** `recipe`),
`recipeHash` (sha256 of the sorted `name|qty|unit` triples), `riskLevel` and `expiresAt` (propose
time + 5 minutes). The client may choose `create` / `inventoryItemId` after seeing the card and
may deselect ingredients, but cannot introduce or alter an ingredient. All binding checks run
before the claim, so a rejected confirmation leaves the proposal pending and retryable. The
claim is a single `updateMany` filtered on `actionStatus: null`, so two concurrent requests
cannot both write; its `claimedAt` timestamp lets startup release only stale claims. A failed
write releases the claim to pending and stays retryable. `replayed: true` appears only on the
replay answer; a fresh execution omits it.

Both **responses** always carry one top-level field (the *request* field of the same name is
`@IsOptional()` in both DTOs):

| route | field |
| --- | --- |
| `POST /assistant/message` | `conversationId: string` alongside `text` / `report?` / `action?` / `model?` / `usage?` / `clarification?` / `evidence?` / `grounding?` / `truncated?` |
| `POST /assistant/execute` | `conversationId: string` alongside `ok` / `message` |

On the response it is always a string, never null and never absent: when the request omits
`conversationId` the service opens a conversation and returns the new id.

## 7. i18n keys added

Flat snake_case, unprefixed inside `assistant.json` — the file IS the namespace. `fa` is the
source of truth and uses a full Persian sentence with a trailing `.`.

| key | thrown as |
| --- | --- |
| `conversation_created` | — |
| `conversation_deleted` | `results.message(...)` key only |
| `conversation_not_found` | `NotFoundException` |
| `conversation_quota_exceeded` | `BadRequestException` |
| `action_not_found` | `BadRequestException` |
| `action_required` | `BadRequestException` |
| `proposal_mismatch` | `BadRequestException` |
| `proposal_expired` | `BadRequestException` |
| `confirmation_text_required` | `BadRequestException` |
| `no_menus_yet` | `NotFoundException` |
| `no_items_yet` | `NotFoundException` |
| `inventory_item_not_found` | `NotFoundException` |
| `recipe_not_found` | `NotFoundException` |
| `recipe_ingredient_missing` | `BadRequestException` |
| `action_partial` | envelope message when `ok === false` (partial write) |
| `post_verify_failed` | `InternalServerErrorException` (post-write re-read mismatch) |
| `tool_not_available_on_plan` | prose in `/message` for one blocked tool, not an exception (W0-13) |
| `too_many_targets` | `BadRequestException` (W0-11) |
| `ambiguous_target` | `200` clarification block with up to five options; no write (W0-11، #266) |
| `target_not_found` | `NotFoundException` (W0-11) |

Throw sites use the **namespaced** string and never translate at the throw:

```ts
throw new NotFoundException('assistant.inventory_item_not_found');
```

`AllExceptionsFilter` runs `i18n.t()` on it. The file-level key is unprefixed; the string on
the wire is `assistant.<key>`. No `menu.*`, `category.*`, `item.*` or `subscription.*` keys
were added — the assistant borrows those from their own namespaces.

## 8. Deliberately unchanged

- Route convention `GET /`, `GET /:id`, `POST /create`, `POST /update`, `DELETE /:id`. No PUT,
  no PATCH. Every route above is JSON, never multipart — no `UploadForm` interceptor on any.
- Existing throttles: `POST /assistant/message` 20/min, `POST /assistant/execute` 10/min.
- The `ResponseInterceptor` envelope `{ success, statusCode, message, data }`, plus `meta` on the
  conversation list and `errors` on a 400.
- `AssistantReport` apart from the additive W0-05 `generatedAt` key (§5b) and the additive
  W0-06 `truncated` / `totalRows` keys (§5c), `AssistantReportRow`, `AssistantReportMetric`,
  `AssistantActionChange`,
  `AssistantUsage`, `AssistantHistoryEntryDto` and the `history` contract.
- `app.module.ts` — `InventoryModule` already exports `RecipeService` and `InventoryService` and
  `AssistantModule` already imports it. The conversation model registers inside
  `assistant.module.ts` via
  `PrismaService` (the module is global; no model registration block).

## 9. Expansion wave (product سند §۳): 58 tools, persisted grounding, resume

The registry grew from 15 to 58 tools (28 reads, 30 writes) in
`ASSISTANT_TOOLS` order. Everything in §1–§8 still holds unchanged for the
original fifteen. The expansion adds:

**Reads** — `list_menus`, `find_menu_items`, `orders_overview`, `order_lookup`,
`tables_overview`, `reservations_overview`, `purchase_overview`,
`stock_proposal_suggest`, `stock_proposal_list`, `reports_overview`,
`expense_report`, `shift_report`, `cash_register_report`, `ratings_insight`,
`complaint_insight`, `debt_report`, `employee_list`, `subscription_status`,
`daily_briefing`, `app_help`, `capability_lookup`. All answer as `report`
cards through the owning module's public service with the tenant id. Contact
data never reaches a card or the model: no phone, email, address, complaint
text, username or credential (enforced by builders + `redactForModel` on the
model copy). `reports_overview` degrades per-section on a plan refusal
(`sectionUnavailable` footer text) instead of failing the whole answer;
`daily_briefing` degrades per-section the same way and distinguishes
unavailable vs failed sections. `stock_proposal_suggest` prints its
assumption (restore to twice the reorder point) and is an estimate, never a
ledger number.

**Writes** — `item_update`, `menu_update`, `category_update`, `recipe_upsert`
(same §2a/§2b recipe pair as `menu_item`), `order_status` (forward statuses
only — `cancelled` is not in the enum), `table_create`, `table_update`,
`reservation_create`, `reservation_move` (no `cancelled`), `purchase_order_create`
(creates a **draft**; nothing is sent to a supplier),
`purchase_order_approve`, `purchase_receive`, `cash_register_create`,
`cash_register_update`, `shift_start` (owner-self shift only),
`shift_end` (risk 3), `expense_create`, `expense_update`, `complaint_reply`
(never notifies the customer), `rating_visibility`, `employee_register_assign`
(risk 3), `debt_settle` (risk 3). Every draft proves the target and reads live
before-values; every execute re-proves ownership/state, writes through the
owning service, re-reads, and only then reports success — the same
`{ ok, requestId, auditId, result, partial?, replayed? }` shape as §5a.

Two writes carry **server-stamped** args the model must never set (validated
as optional keys, overwritten at propose): `purchase_receive.idempotencyKey`
(random UUID), `shift_end.expectedCash` and `debt_settle.expectedBalance`
(the live values at propose time). At execute, a moved cash/balance is
`400 assistant.proposal_stale` — a fresh preview and fresh consent, never a
silent write (§۶.۲). New error keys (both locales): `tool_disabled`,
`proposal_stale`, `clarification_expired`, `shift_already_open`,
`no_open_shift`, `target_not_ready`, `knowledge_unavailable`.

**Deliberately not tools** (§۶.۴/§۶.۵): order/reservation/purchase cancel,
refunds, campaign send/test-send/schedule, complaint notify, employee
credentials/capabilities/deactivation, permanent deletes, subscription
purchase/renewal, ownership and security changes. The system prompt points
the owner at the official panel page for each.

**Group offering + kill-switch (§۵/§۷).** Per request the model is offered a
deterministic keyword grouping (≤24 tools, always-set first, reads before
writes; history user turns classify too). No keyword match offers the full
set. A call naming an unoffered or disabled tool returns an error tool
result, never an execution. `ASSISTANT_DISABLED_TOOLS` (comma-separated)
removes tools from both the offer and `/execute`
(`400 assistant.tool_disabled`) without touching any other capability.

**Clarification round-trip (§۵).** The clarification card, evidence,
grounding and `truncated` now persist on the turn (migration
`20261226000000_assistant_grounding_knowledge`), and the interrupted call's
resume payload (`pendingIntent`: tool + original args + target arg, internal
only — never on the wire) is stored beside it. `POST /assistant/message` gains
an optional `clarification: { id, optionId }`: the service re-validates the
stored card (same thread, unexpired, option offered, tool known/enabled),
fills exactly that arg, drops the name key it came from, and runs the tool
without a model round-trip. A write outcome still only proposes. Stale or
foreign picks are `400 assistant.clarification_expired`. The conversation
routes expose `clarification`/`evidence`/`grounding`/`truncated` on turns;
`pendingIntent` never leaves the server.

**Knowledge base (§۲).** `backend/src/knowledge/` holds public product docs
only (`KnowledgeDocument`/`KnowledgeChunk`; embeddings are a plain `Float[]`
column — no pgvector image change — and retrieval degrades to keyword-only
when `EMBEDDINGS_BASE_URL` is empty). Ingest offline with
`npm run knowledge:ingest -- <docs-root>` (or the bind-mounted container
command in the CLI header); documents that leave the tree are retired.
`app_help` answers from retrieved chunks plus the capability catalog
(`knowledge-catalog.ts`: web/mobile paths and published state per topic —
campaigns are honestly unpublished) with `kind: 'document'` evidence
carrying `sourcePath`/`chunkId`; with no accepted catalog row (exact topic or a
strict distinctive-token win — a tie or a stopword-only match resolves to
nothing) and no strong document hit, the help tool is suppressed entirely: no
report, no evidence and no grounding are attached or stored, and the model
answers with a clarifying question or the stated limitation instead of
inventing a path. («تأیید نشد» remains only as the path metric of a resolved
but unpublished capability.) Tenant data is never ingested.

**Telemetry (§۷).** Each assistant turn stores `requestId`, `modelName`,
`toolName`, token counts and `latencyMs` (no raw prompts).
`GET /assistant/admin/metrics?days=N` (`@Roles('admin')`) aggregates turns,
tokens, average latency, grounding failures (`numericCheck === 'failed'`,
counted — never as success) and per-tool volumes over a bounded scan; the
admin panel renders it at `/assistant-metrics`.
