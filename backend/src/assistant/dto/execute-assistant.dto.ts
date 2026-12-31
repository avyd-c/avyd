import {
  IsBoolean,
  IsIn,
  IsUUID,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';

/**
 * Every tool the assistant can answer with, in the order the tools rail shows
 * them (`frontend/src/features/assistant/catalog.ts`). The tool registry builds
 * both the upstream OpenAI tool definitions and `args` validation from this
 * array, so the fifteen names are declared once.
 *
 * The first group is read-only and answers inside `POST /assistant/message`
 * as a `report`; the second group writes and only ever returns a draft.
 * {@link ASSISTANT_EXECUTABLE_TOOLS} is the second group. Sensitive executions
 * (سند §۶.۴/§۶.۵) are not tools at all: cancel, refund, campaign send,
 * credential changes, permanent deletes and subscription purchase stay
 * panel-only, and the system prompt says so.
 */
export const ASSISTANT_TOOLS = [
  'sales_report',
  'stock_audit',
  'customer_insight',
  'inventory_search',
  'recipe_lookup',
  'theme_suggest',
  'menu_engineering',
  // سند §۳ expansion reads (wave 3): every domain the owner can already see
  // in the panel is readable here with the same numbers, tenant-scoped.
  'list_menus',
  'find_menu_items',
  'orders_overview',
  'order_lookup',
  'tables_overview',
  'reservations_overview',
  'purchase_overview',
  'stock_proposal_suggest',
  'stock_proposal_list',
  'reports_overview',
  'expense_report',
  'shift_report',
  'cash_register_report',
  'ratings_insight',
  'complaint_insight',
  'debt_report',
  'employee_list',
  'subscription_status',
  'daily_briefing',
  'app_help',
  'capability_lookup',
  'price_update',
  'menu_item',
  'menu_create',
  'category_create',
  'theme_apply',
  'inventory_create',
  'stock_in',
  'stock_adjust',
  // سند §۳ expansion writes: daily operations only, all propose-then-confirm.
  // Sensitive executions (§۶.۴/§۶.۵) are deliberately absent — order/reservation
  // cancel, refunds, campaign sends, credential/access changes beyond register
  // assignment, deletes, subscription purchase: guide-only via the panel.
  'item_update',
  'menu_update',
  'category_update',
  'recipe_upsert',
  'order_status',
  'table_create',
  'table_update',
  'reservation_create',
  'reservation_move',
  'purchase_order_create',
  'purchase_order_approve',
  'purchase_receive',
  'cash_register_create',
  'cash_register_update',
  'shift_start',
  'shift_end',
  'expense_create',
  'expense_update',
  'complaint_reply',
  'rating_visibility',
  'employee_register_assign',
  'debt_settle',
] as const;
export type AssistantToolName = (typeof ASSISTANT_TOOLS)[number];

/**
 * Bounds that are part of the wire.
 *
 * Exported, like `ASSISTANT_PROMPT_MAX_LENGTH` in the message DTO, because three
 * consumers have to agree on them: `TOOL_SPECS` builds the upstream JSON Schema
 * from these numbers, the validators enforce them server-side, and the clients
 * restate them in their own schemas. A bound only one of the three knows is a
 * request that fails for no visible reason.
 *
 * The two enums are deliberately NOT redeclared here: `direction` stays
 * `PRICE_DIRECTIONS` beside the `price_update` schema in
 * `services/assistant-tools.ts`, and `theme` is `MENU_THEMES` from
 * `src/menu/menu-themes.ts` — the one list the menu schema validates against.
 */
export const ASSISTANT_DAYS_MAX = 365;
export const ASSISTANT_SEARCH_MAX_LENGTH = 120;
export const ASSISTANT_CUISINE_MAX_LENGTH = 60;
export const ASSISTANT_STYLE_MAX_LENGTH = 60;
export const ASSISTANT_RECIPE_MAX_INGREDIENTS = 20;
export const ASSISTANT_RECIPE_REASON_MAX_LENGTH = 300;
export const ASSISTANT_RECIPE_NAME_MAX_LENGTH = 120;

/**
 * The subset `POST /assistant/execute` accepts — the eight tools that write.
 *
 * The seven read-only tools answer inside `POST /assistant/message` (as a
 * `report`) and never reach the confirmation channel, so naming one here is a
 * 400 with `assistant.invalid_tool` rather than a silent no-op.
 *
 * ## `args` schemas (one JSON Schema per tool, `additionalProperties: false`)
 *
 * The blocks below and `TOOL_SPECS` in `services/assistant-tools.ts` are one
 * declaration seen from two sides — the JSON the upstream model is handed, and
 * the rules the server re-checks on confirm. Every schema sets
 * `additionalProperties: false`, because an argument the tool never declared is
 * an argument the model invented, and accepting it in the draft while rejecting
 * it on confirm would leave the owner with a button that cannot work.
 *
 * `sales_report` / `customer_insight`
 * ```json
 * { "type": "object", "additionalProperties": false, "properties": { "days": { "type": "integer", "minimum": 1, "maximum": 365 } } }
 * ```
 * `days` defaults to 7 for `sales_report` and 30 for `customer_insight`.
 *
 * `stock_audit` takes `{}` — no arguments.
 *
 * `inventory_search`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "properties": {
 *     "search": { "type": "string", "maxLength": 120 },
 *     "lowStock": { "type": "boolean" }
 *   }
 * }
 * ```
 * Both keys are optional: with neither, it reads the owner's whole pantry.
 *
 * `recipe_lookup`
 * ```json
 * { "type": "object", "additionalProperties": false, "required": [], "properties": { "menuItemId": { "type": "string" }, "itemName": { "type": "string" } } }
 * ```
 * Either `menuItemId` or the name the owner said (`itemName`) is required. A
 * name is resolved to an owned id before the draft is built; zero matches are
 * `assistant.target_not_found` and several are `assistant.ambiguous_target`.
 * A menu item with no recipe is a 404 `assistant.recipe_not_found`, and an id
 * that is not the owner's is the same 404 as an unknown one.
 *
 * `theme_suggest`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "properties": {
 *     "cuisine": { "type": "string", "maxLength": 60 },
 *     "style": { "type": "string", "maxLength": 60 }
 *   }
 * }
 * ```
 * Read-only: it returns palette, font and radius suggestions and writes
 * nothing. `theme_apply` is the tool that changes a menu.
 *
 * `menu_engineering`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "properties": {
 *     "days": { "type": "integer", "minimum": 1, "maximum": 365 },
 *     "from": { "type": "string", "maxLength": 64 },
 *     "to": { "type": "string", "maxLength": 64 }
 *   }
 * }
 * ```
 * The per-item profitability matrix over a clamped local-day window (default
 * 30 days, at most 30). Each row carries the live price, the recorded recipe
 * cost (or `costKnown: false`), the margin, units sold, revenue and the
 * star/plowhorse/puzzle/dog class against the median popularity and margin.
 * It reads `ReportsService.getMenuEngineering`, so a plan without the orders
 * feature answers `assistant.tool_not_available_on_plan` rather than a 403.
 *
 * `price_update`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["percent", "direction"],
 *   "properties": {
 *     "itemIds": { "type": "array", "items": { "type": "string" }, "maxItems": 50 },
 *     "categoryId": { "type": "string" },
 *     "categoryName": { "type": "string", "maxLength": 120 },
 *     "itemName": { "type": "string", "maxLength": 120 },
 *     "query": { "type": "string", "maxLength": 120 },
 *     "percent": { "type": "integer", "minimum": 1, "maximum": 90 },
 *     "direction": { "type": "string", "enum": ["increase", "decrease"] }
 *   }
 * }
 * ```
 * At least one of `itemIds` / `itemName` / `categoryId` / `categoryName` /
 * `query` must be present — the service rejects "reprice everything" with
 * `assistant.invalid_tool_args`. Names are resolved to owned ids before the
 * draft; more than 20 targets are `assistant.too_many_targets`. It maps onto
 * `UpdateItemDto` per item as `{ itemId, price: Math.round(price * factor) }`,
 * where `price` is read from the stored item in the same unit the menu stores,
 * never from the model.
 *
 * `menu_item`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["name", "price"],
 *   "properties": {
 *     "categoryId": { "type": "string" },
 *     "categoryName": { "type": "string", "maxLength": 120 },
 *     "name": { "type": "string", "maxLength": 80 },
 *     "price": { "type": "number", "minimum": 0 },
 *     "description": { "type": "string", "maxLength": 500 },
 *     "available": { "type": "boolean" },
 *     "image": { "type": "string" },
 *     "recipe": { "type": "object" }
 *   }
 * }
 * ```
 * `recipe` is the propose-side sub-object below — the only nested shape the
 * model writes. `image` is optional here and in `CreateItemDto`, but the
 * assistant cannot upload and never copies an image off another item, so it
 * resolves to `''` when the model omits it.
 *
 * The propose-side recipe (`suggested` shape, what the model emits)
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["suggested", "ingredients"],
 *   "properties": {
 *     "suggested": { "type": "boolean" },
 *     "reason": { "type": "string", "maxLength": 300 },
 *     "ingredients": {
 *       "type": "array",
 *       "minItems": 1,
 *       "maxItems": 20,
 *       "items": {
 *         "type": "object",
 *         "additionalProperties": false,
 *         "required": ["name", "qty", "unit"],
 *         "properties": {
 *           "name": { "type": "string", "maxLength": 120 },
 *           "qty": { "type": "number" },
 *           "unit": { "type": "string" }
 *         }
 *       }
 *     }
 *   }
 * }
 * ```
 * `validateToolArgs` (the model path) accepts THIS shape only. The owner then
 * ticks the boxes and the client echoes back the execute-side shape —
 * `{ create, ingredients: [{ name, qty, unit, inventoryItemId?, createIfMissing? }] }`
 * — which `validateExecuteArgs` owns as a separate check, because accepting
 * either shape in either direction would let a confirmed button write an
 * ingredient the owner never approved.
 *
 * `menu_create`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["name"],
 *   "properties": {
 *     "name": { "type": "string", "minLength": 2, "maxLength": 80 },
 *     "theme": { "type": "string", "enum": ["classic", "midnight", "garden", "ocean", "blossom", "sunset"] },
 *     "description": { "type": "string", "maxLength": 500 },
 *     "defaultLanguage": { "type": "string" }
 *   }
 * }
 * ```
 * Any tool that needs a menu to write into and finds none is a 404
 * `assistant.no_menus_yet`; creating one is this tool's job.
 *
 * `category_create`
 * ```json
 * { "type": "object", "additionalProperties": false, "required": ["name"], "properties": { "menuId": { "type": "string" }, "menuName": { "type": "string" }, "name": { "type": "string" } } }
 * ```
 *
 * `theme_apply`
 * ```json
 * { "type": "object", "additionalProperties": false, "required": ["theme"], "properties": { "menuId": { "type": "string" }, "menuName": { "type": "string" }, "theme": { "type": "string", "enum": ["classic", "midnight", "garden", "ocean", "blossom", "sunset"] } } }
 * ```
 * Both accept either a menu id or the menu's name; names resolve to ids the
 * owner actually holds before the draft is returned.
 *
 * `inventory_create`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["name", "unit"],
 *   "properties": {
 *     "name": { "type": "string", "maxLength": 120 },
 *     "unit": { "type": "string" },
 *     "minStock": { "type": "number" },
 *     "description": { "type": "string", "maxLength": 500 }
 *   }
 * }
 * ```
 * `unit` is free text (`kg`, `g`, `lit` …): the unit type and the base storage
 * unit are derived server-side by the inventory module, never by the assistant.
 *
 * `stock_in`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["qty", "unit", "unitPrice"],
 *   "properties": {
 *     "itemId": { "type": "string" },
 *     "itemName": { "type": "string", "maxLength": 120 },
 *     "qty": { "type": "number" },
 *     "unit": { "type": "string" },
 *     "unitPrice": { "type": "number" },
 *     "batchNumber": { "type": "string", "maxLength": 60 },
 *     "expiryDate": { "type": "string" }
 *   }
 * }
 * ```
 * `unitPrice` is per ONE `unit`, not per base unit — the same convention
 * `StockInDto.unitPrice` documents.
 *
 * `stock_adjust`
 * ```json
 * {
 *   "type": "object",
 *   "additionalProperties": false,
 *   "required": ["delta", "unit"],
 *   "properties": {
 *     "itemId": { "type": "string" },
 *     "itemName": { "type": "string", "maxLength": 120 },
 *     "delta": { "type": "number" },
 *     "unit": { "type": "string" },
 *     "unitCost": { "type": "number" },
 *     "notes": { "type": "string", "maxLength": 500 }
 *   }
 * }
 * ```
 * `delta` is signed: positive adds stock, negative removes it. An unknown or
 * foreign `itemId` is a 404 `assistant.inventory_item_not_found` for all three
 * inventory tools.
 *
 * ## Expansion tools (سند §۳, wave 3)
 *
 * Reads (`list_menus`, `find_menu_items`, `orders_overview`, `order_lookup`,
 * `tables_overview`, `reservations_overview`, `purchase_overview`,
 * `stock_proposal_suggest`, `stock_proposal_list`, `reports_overview`,
 * `expense_report`, `shift_report`, `cash_register_report`, `ratings_insight`,
 * `complaint_insight`, `debt_report`, `employee_list`, `subscription_status`,
 * `daily_briefing`, `app_help`, `capability_lookup`) take only the optional
 * filters their `TOOL_SPECS` entries declare (`days`/`from`/`to` windows,
 * `status`, name-or-id selectors). Every name selector resolves to an owned
 * id before any card exists, exactly like the first wave; ambiguous names
 * answer with a clarification, never a guess. Contact data never reaches a
 * card or the model: no phone, email, address, complaint text or login name.
 *
 * Writes add the daily operations the panel already allows the owner, each
 * propose-then-confirm with before/after rows:
 * `item_update`/`menu_update`/`category_update` (live before-values),
 * `recipe_upsert` (the same §2a/§2b recipe pair as `menu_item`),
 * `order_status` (forward transitions only — `cancelled` is NOT offered),
 * `table_create`/`table_update`, `reservation_create`/`reservation_move`
 * (no `customerPhone` collected in chat; `cancelled` NOT offered),
 * `purchase_order_create` (creates a DRAFT order — nothing is sent to a
 * supplier), `purchase_order_approve`, `purchase_receive` (the server stamps
 * `idempotencyKey` into the draft args at propose time; the model never sets
 * it), `cash_register_create`/`cash_register_update`, `shift_start`
 * (owner-self shift only),
 * `shift_end` (risk 3; the server stamps the live `expectedCash` at propose
 * time and execute refuses a stale proposal whose cash moved),
 * `expense_create`/`expense_update`, `complaint_reply` (reply text is the
 * owner's approved words; the SMS notify is NOT offered),
 * `rating_visibility` (stars/comment are immutable — visibility only),
 * `employee_register_assign` (risk 3, an access change; capabilities and
 * credentials are NOT offered), and `debt_settle` (risk 3; records a payment
 * the owner received — it moves no money and the server stamps
 * `expectedBalance` at propose time so a changed balance forces a fresh
 * preview, سند §۶.۲). `shift_end`/`debt_settle` `expected*` args are
 * server-stamped: a model payload carrying them is overwritten at propose.
 */
export const ASSISTANT_EXECUTABLE_TOOLS = [
  'price_update',
  'menu_item',
  'menu_create',
  'category_create',
  'theme_apply',
  'inventory_create',
  'stock_in',
  'stock_adjust',
  'item_update',
  'menu_update',
  'category_update',
  'recipe_upsert',
  'order_status',
  'table_create',
  'table_update',
  'reservation_create',
  'reservation_move',
  'purchase_order_create',
  'purchase_order_approve',
  'purchase_receive',
  'cash_register_create',
  'cash_register_update',
  'shift_start',
  'shift_end',
  'expense_create',
  'expense_update',
  'complaint_reply',
  'rating_visibility',
  'employee_register_assign',
  'debt_settle',
] as const;
export type AssistantExecutableToolName =
  (typeof ASSISTANT_EXECUTABLE_TOOLS)[number];

/**
 * `POST /assistant/execute` — run one confirmed tool.
 *
 * `args` is deliberately an open object rather than a nested DTO: the pipe is
 * `forbidNonWhitelisted`, so a nested DTO would have to enumerate every tool's
 * arguments and would 400 any key the model invents. Validation moves to the
 * service, which checks `args` against that tool's JSON Schema above and throws
 * `BadRequestException('assistant.invalid_tool_args')` — including for an
 * unknown argument key, which is why every schema sets
 * `additionalProperties: false`.
 *
 * Echoed arguments are never trusted as instructions: the service re-reads the
 * current row before writing, so a price that moved since the proposal is
 * repriced from the stored value rather than from `args`.
 */
export class ExecuteAssistantDto {
  @IsNotEmpty()
  @IsString()
  @IsIn([...ASSISTANT_EXECUTABLE_TOOLS], {
    message: 'assistant.invalid_tool',
  })
  tool: string;

  @IsNotEmpty()
  @IsObject({ message: 'assistant.invalid_tool_args' })
  args: Record<string, unknown>;

  /**
   * The owner's explicit approval. A required boolean, and the server-side
   * half of "the assistant never edits anything silently": `false` is
   * `400 assistant.confirmation_required`, so a proposal that is merely
   * rendered can never execute itself.
   */
  @IsBoolean()
  confirmation: boolean;

  /**
   * The stored conversation this execution belongs to.
   *
   * Same rule as `MessageAssistantDto.conversationId`: absent opens one, present
   * is ownership-checked in the service, and a conversation belonging to
   * somebody else is a 404 `assistant.conversation_not_found` — never a 403.
   * The id comes back on the result so the client can keep the turn in the
   * thread it belongs to.
   */
  @IsOptional()
  @IsString()
  @IsUUID('all')
  conversationId?: string;

  /**
   * The proposal turn this confirmation belongs to.
   *
   * Optional at the DTO layer only, so existing clients are not rejected by
   * the pipe. From wave 0 the service requires it on every execution and
   * throws `400 assistant.action_required` when it is absent; the sole
   * exception is `ASSISTANT_LEGACY_EXECUTE === 'true'` (read via
   * `ConfigService`), which keeps the opt-in legacy path for older clients
   * and the web assistant. When present, the service claims that exact
   * stored proposal atomically before writing; a repeat of the same id is a
   * `200` with no second write.
   */
  @IsOptional()
  @IsString()
  @IsUUID('all')
  actionId?: string;

  /**
   * The exact L3 confirmation phrase carried by the risk=3 proposal draft.
   *
   * Only `risk=3` proposals (currently `stock_adjust` with a negative
   * `delta`) carry a phrase. The DTO cannot know the stored turn's risk, so
   * this stays optional here: the service requires it for those proposals
   * and throws `400 assistant.confirmation_text_required` when it is missing.
   */
  @IsOptional()
  @IsString()
  confirmationText?: string;
}
