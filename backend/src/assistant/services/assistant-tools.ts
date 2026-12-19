import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { MENU_THEMES, type MenuThemeId } from 'src/menu/menu-themes';
import {
  ASSISTANT_CUISINE_MAX_LENGTH,
  ASSISTANT_DAYS_MAX,
  ASSISTANT_EXECUTABLE_TOOLS,
  ASSISTANT_RECIPE_MAX_INGREDIENTS,
  ASSISTANT_RECIPE_NAME_MAX_LENGTH,
  ASSISTANT_RECIPE_REASON_MAX_LENGTH,
  ASSISTANT_SEARCH_MAX_LENGTH,
  ASSISTANT_STYLE_MAX_LENGTH,
  ASSISTANT_TOOLS,
  type AssistantExecutableToolName,
  type AssistantToolName,
} from '../dto/execute-assistant.dto';
import {
  ASSISTANT_HISTORY_MAX_TURNS,
  type AssistantHistoryEntryDto,
} from '../dto/message-assistant.dto';
import type {
  ReportsCustomerInsight,
  ReportsOverviewResponse,
} from '../../reports/reports.service';
import {
  addLocalDays,
  localDayKey,
  startOfLocalDay,
} from '../../reports/reports.breakdowns';
import type {
  MenuEngineeringClass,
  MenuEngineeringReport,
  MenuEngineeringRow,
} from '../../reports/menu-engineering';

// ───────────────────────────────────────────────────────────────────────────
// What the upstream model is told
// ───────────────────────────────────────────────────────────────────────────

/**
 * The one system turn every request carries.
 *
 * English on purpose: it is addressed to the model, not to the owner, and the
 * model answers in the language the owner wrote in. The owner's own words are
 * the only place Persian enters a request.
 *
 * Three sentences carry the rules. The read tools answer inside this turn with
 * real numbers and the write tools only ever propose; `menu_item` may suggest a
 * recipe but the owner alone decides whether it is created, so the three
 * execute-only keys must never appear in a model payload. The server enforces
 * all of it regardless, but a model that believes it can edit — or that believes
 * it can approve its own recipe — will spend a turn finding out otherwise.
 */
export const ASSISTANT_SYSTEM_PROMPT = [
  'You are the in-app assistant for a restaurant owner (a Persian dashboard, but answer in the language the owner used).',
  'Read tools, which answer with the real numbers of this one restaurant: sales_report, stock_audit, customer_insight, inventory_search, recipe_lookup, theme_suggest, menu_engineering.',
  'Write tools, which only ever PROPOSE a change: price_update, menu_item, menu_create, category_create, theme_apply, inventory_create, stock_in, stock_adjust.',
  'The read tools return real numbers for this owner only. Never invent a number, a customer, a product or an ingredient — if a tool was not called, you do not know.',
  'A write tool never changes anything when you call it: it returns a draft the owner must confirm. Describe what will change and stop.',
  'For price_update, pass the name the owner said as `query` (or an id you already have) — never ask the owner for ids. Call menu_engineering first when the owner asks which price to fix: it shows the margin and class of each item.',
  'menu_item MAY carry a recipe (its ingredients and one sentence of reason), but you MUST NOT set create, inventoryItemId or createIfMissing: those are the owner answers after your proposal, and a payload that sets them is rejected.',
  'Units are free text: write the unit the owner used (kg, g, lit, عدد) and never guess the base unit. unitPrice on stock_in is the price of ONE unit, and delta on stock_adjust is signed — positive adds stock, negative removes it.',
  'Keep the answer short: a few plain sentences, or one sentence when a report card is attached.',
].join(' ');

// ───────────────────────────────────────────────────────────────────────────
// Argument schemas — one declaration, two consumers
// ───────────────────────────────────────────────────────────────────────────

/**
 * A nested object argument, published inline.
 *
 * There is no `$ref` and no `definitions` block: the model is handed the recipe
 * shape in full, and the same object is re-checked on confirm.
 */
interface ObjectArgument {
  type: 'object';
  required: readonly string[];
  properties: Readonly<Record<string, ArgumentSpec>>;
  /**
   * Exactly one of these keys must be present.
   *
   * The recipe ingredient's `inventoryItemId` / `createIfMissing` pair is the
   * one place in the table where two keys are alternatives rather than
   * independent: a name that resolved has an id and nothing left to create, a
   * name that did not resolve has no id and one unanswered question.
   */
  exactlyOneOf?: readonly string[];
}

/**
 * A declarative description of one tool argument.
 *
 * The OpenAI JSON Schema the model sees and the validator the server runs are
 * generated from the SAME table, so they cannot drift: a bound the model was
 * never told about is a bound no request could satisfy, and a bound the server
 * enforces that the model was not told about is a request that fails for no
 * visible reason. These schemas are the ones documented on
 * `ExecuteAssistantDto`.
 *
 * The bounds themselves are the exported constants of that DTO, never literals
 * here — a client restating them has to agree with the model and the validator,
 * and the schema in the DTO TSDoc is the third copy.
 */
type ArgumentSpec =
  | {
      type: 'string';
      minLength?: number;
      maxLength?: number;
      enum?: readonly string[];
    }
  | { type: 'number'; minimum?: number }
  | { type: 'integer'; minimum?: number; maximum?: number }
  | { type: 'boolean' }
  | {
      type: 'array';
      items: 'string' | ObjectArgument;
      minItems?: number;
      maxItems: number;
    }
  | ObjectArgument;

type ArrayArgument = Extract<ArgumentSpec, { type: 'array' }>;

interface ToolSpec {
  /** Sent to the model, never shown to the owner. */
  description: string;
  required: readonly string[];
  properties: Readonly<Record<string, ArgumentSpec>>;
  /** At least one of these keys must be present. */
  atLeastOneOf?: readonly string[];
}

const DAYS = (max: number): ArgumentSpec => ({
  type: 'integer',
  minimum: 1,
  maximum: max,
});

/** The `direction` enum, declared next to the table that uses it. */
const PRICE_DIRECTIONS = ['increase', 'decrease'] as const;

/**
 * The recipe the model writes — the propose direction (§2a).
 *
 * `suggested` and `ingredients` are required, `reason` is the single Persian
 * sentence explaining the proposal. Nothing here decides whether the recipe is
 * created: that answer belongs to the owner and only the execute shape carries
 * it.
 */
const PROPOSE_RECIPE_SPEC: ObjectArgument = {
  type: 'object',
  required: ['suggested', 'ingredients'],
  properties: {
    suggested: { type: 'boolean' },
    reason: { type: 'string', maxLength: ASSISTANT_RECIPE_REASON_MAX_LENGTH },
    ingredients: {
      type: 'array',
      minItems: 1,
      maxItems: ASSISTANT_RECIPE_MAX_INGREDIENTS,
      items: {
        type: 'object',
        required: ['name', 'qty', 'unit'],
        properties: {
          name: {
            type: 'string',
            maxLength: ASSISTANT_RECIPE_NAME_MAX_LENGTH,
          },
          qty: { type: 'number' },
          unit: { type: 'string' },
        },
      },
    },
  },
};

/**
 * The recipe the client echoes back after the owner ticks the boxes — the
 * execute direction (§2b).
 *
 * Never published to the model: the server rejects a model payload that carries
 * `create`, `inventoryItemId` or `createIfMissing` precisely because a model
 * that could send them could confirm its own write.
 */
const EXECUTE_RECIPE_SPEC: ObjectArgument = {
  type: 'object',
  required: ['create', 'ingredients'],
  properties: {
    create: { type: 'boolean' },
    ingredients: {
      type: 'array',
      minItems: 1,
      maxItems: ASSISTANT_RECIPE_MAX_INGREDIENTS,
      items: {
        type: 'object',
        required: ['name', 'qty', 'unit'],
        exactlyOneOf: ['inventoryItemId', 'createIfMissing'],
        properties: {
          name: {
            type: 'string',
            maxLength: ASSISTANT_RECIPE_NAME_MAX_LENGTH,
          },
          qty: { type: 'number' },
          unit: { type: 'string' },
          inventoryItemId: { type: 'string' },
          createIfMissing: { type: 'boolean' },
        },
      },
    },
  },
};

/** An optional local-day bound passed straight to the reports module. */
const DATE_ARG: ArgumentSpec = { type: 'string', maxLength: 64 };

const TOOL_SPECS: Record<AssistantToolName, ToolSpec> = {
  sales_report: {
    description:
      'Sales over a window: revenue, order count, average order value and the best sellers. Read-only. Use `days` (default 7) or explicit ISO local dates `from`/`to` (`YYYY-MM-DD`).',
    required: [],
    properties: {
      days: DAYS(ASSISTANT_DAYS_MAX),
      from: DATE_ARG,
      to: DATE_ARG,
    },
  },
  stock_audit: {
    description:
      'Ingredient stock: what is running low, what expires soon, and what the pantry is worth. Read-only, takes no arguments.',
    required: [],
    properties: {},
  },
  customer_insight: {
    description:
      'Who ordered: how many active customers, how many came back, and who spent the most. Read-only. Use `days` (default 30) or explicit ISO local dates `from`/`to` (`YYYY-MM-DD`).',
    required: [],
    properties: {
      days: DAYS(ASSISTANT_DAYS_MAX),
      from: DATE_ARG,
      to: DATE_ARG,
    },
  },
  inventory_search: {
    description:
      'Look through the pantry: every ingredient, only the ones running low (`lowStock`), or the ones whose name contains `search`. Read-only. With neither key it reads the whole pantry.',
    required: [],
    properties: {
      search: { type: 'string', maxLength: ASSISTANT_SEARCH_MAX_LENGTH },
      lowStock: { type: 'boolean' },
    },
  },
  recipe_lookup: {
    description:
      'The recipe of one menu item: its ingredients, how much of each, and what one serving costs right now. Read-only. Pass `menuItemId` or the name the owner said as `itemName`. An item with no recipe is not found.',
    required: [],
    properties: {
      menuItemId: { type: 'string' },
      itemName: { type: 'string', maxLength: 120 },
    },
    atLeastOneOf: ['menuItemId', 'itemName'],
  },
  theme_suggest: {
    description:
      'Suggest a menu theme for this restaurant — palette, font and radius — from the cuisine or the style the owner names. Read-only: it recommends, `theme_apply` is what changes.',
    required: [],
    properties: {
      cuisine: { type: 'string', maxLength: ASSISTANT_CUISINE_MAX_LENGTH },
      style: { type: 'string', maxLength: ASSISTANT_STYLE_MAX_LENGTH },
    },
  },
  menu_engineering: {
    description:
      'The menu-engineering matrix: for every menu item, the live price, the recorded recipe cost (or an explicit unknown), the margin, units sold and revenue in the window, and the four-way class (star, plowhorse, puzzle, dog) against the median popularity and margin. Read-only. Use `days` (default 30) or ISO local dates `from`/`to`; the reports clamp keeps at most the last 30 days.',
    required: [],
    properties: {
      days: DAYS(ASSISTANT_DAYS_MAX),
      from: DATE_ARG,
      to: DATE_ARG,
    },
  },
  price_update: {
    description:
      'PROPOSE a percentage price change on specific menu items or on one whole category. Changes nothing — it returns a draft for the owner to confirm. Requires `percent` (1-90) and `direction`, plus at least one of `itemIds`, `categoryId` or `query`. Never ask the owner for ids: pass the name they said as `query`.',
    required: ['percent', 'direction'],
    properties: {
      itemIds: { type: 'array', items: 'string', maxItems: 50 },
      categoryId: { type: 'string' },
      categoryName: { type: 'string', maxLength: ASSISTANT_SEARCH_MAX_LENGTH },
      query: { type: 'string', maxLength: ASSISTANT_SEARCH_MAX_LENGTH },
      itemName: { type: 'string', maxLength: ASSISTANT_SEARCH_MAX_LENGTH },
      percent: { type: 'integer', minimum: 1, maximum: 90 },
      direction: { type: 'string', enum: PRICE_DIRECTIONS },
    },
    atLeastOneOf: [
      'itemIds',
      'categoryId',
      'categoryName',
      'query',
      'itemName',
    ],
  },
  menu_item: {
    description:
      'PROPOSE a new menu item in an existing category. Changes nothing — it returns a draft for the owner to confirm. Requires `categoryId`, `name` and `price`; `description`, `available`, `image` and `recipe` are optional. Propose a `recipe` when the item is made from pantry ingredients, and let the owner decide whether it is created.',
    required: ['name', 'price'],
    properties: {
      categoryId: { type: 'string' },
      categoryName: { type: 'string', maxLength: 120 },
      name: { type: 'string', maxLength: 80 },
      price: { type: 'number', minimum: 0 },
      description: { type: 'string', maxLength: 500 },
      available: { type: 'boolean' },
      image: { type: 'string' },
      recipe: PROPOSE_RECIPE_SPEC,
    },
    atLeastOneOf: ['categoryId', 'categoryName'],
  },
  menu_create: {
    description:
      'PROPOSE a new menu for this owner. Changes nothing — it returns a draft for the owner to confirm. Requires `name`; `theme`, `description` and `defaultLanguage` are optional.',
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 80 },
      theme: { type: 'string', enum: MENU_THEMES },
      description: { type: 'string', maxLength: 500 },
      defaultLanguage: { type: 'string' },
    },
  },
  category_create: {
    description:
      'PROPOSE a new category inside an existing menu. Changes nothing — it returns a draft for the owner to confirm. Requires `name` and either `menuId` or the menu `menuName`.',
    required: ['name'],
    properties: {
      menuId: { type: 'string' },
      menuName: { type: 'string', maxLength: 120 },
      name: { type: 'string' },
    },
    atLeastOneOf: ['menuId', 'menuName'],
  },
  theme_apply: {
    description:
      'PROPOSE a theme change on one menu. Changes nothing — it returns a draft for the owner to confirm. Requires `theme` and either `menuId` or the menu `menuName`.',
    required: ['theme'],
    properties: {
      menuId: { type: 'string' },
      menuName: { type: 'string', maxLength: 120 },
      theme: { type: 'string', enum: MENU_THEMES },
    },
    atLeastOneOf: ['menuId', 'menuName'],
  },
  inventory_create: {
    description:
      'PROPOSE a new ingredient for the pantry. Changes nothing — it returns a draft for the owner to confirm. Requires `name` and `unit`; `minStock` and `description` are optional. `unit` is free text (kg, g, lit, عدد): the base storage unit is derived server-side.',
    required: ['name', 'unit'],
    properties: {
      name: { type: 'string', maxLength: 120 },
      unit: { type: 'string' },
      minStock: { type: 'number' },
      description: { type: 'string', maxLength: 500 },
    },
  },
  stock_in: {
    description:
      'PROPOSE recording a purchase: it adds stock at a price. Changes nothing — it returns a draft for the owner to confirm. Requires `qty`, `unit`, `unitPrice` and either `itemId` or the pantry item `itemName`; `unitPrice` is the price of ONE `unit`, not of the base unit. `batchNumber` and `expiryDate` are optional.',
    required: ['qty', 'unit', 'unitPrice'],
    properties: {
      itemId: { type: 'string' },
      itemName: { type: 'string', maxLength: 120 },
      qty: { type: 'number' },
      unit: { type: 'string' },
      unitPrice: { type: 'number' },
      batchNumber: { type: 'string', maxLength: 60 },
      expiryDate: { type: 'string' },
    },
    atLeastOneOf: ['itemId', 'itemName'],
  },
  stock_adjust: {
    description:
      'PROPOSE a correction to the stock of one ingredient. Changes nothing — it returns a draft for the owner to confirm. Requires `unit`, a signed `delta` and either `itemId` or the pantry item `itemName`: positive adds stock, negative removes it. `unitCost` and `notes` are optional.',
    required: ['delta', 'unit'],
    properties: {
      itemId: { type: 'string' },
      itemName: { type: 'string', maxLength: 120 },
      delta: { type: 'number' },
      unit: { type: 'string' },
      unitCost: { type: 'number' },
      notes: { type: 'string', maxLength: 500 },
    },
    atLeastOneOf: ['itemId', 'itemName'],
  },
};

/** The seven tools that answer with a report and never write. */
export type AssistantReadToolName = Exclude<
  AssistantToolName,
  AssistantExecutableToolName
>;

/**
 * The one registry of what each tool is and how dangerous it is.
 *
 * `kind` decides the path a tool takes in `AssistantService`: a read answers
 * with a report inside `POST /assistant/message`, a write only ever proposes a
 * draft. `risk` is the card's MAXIMUM risk level (`0` for reads, `1`–`3` for
 * writes); a builder may downgrade one direction of a tool — `stock_adjust`
 * proposes risk 2 for an increase and 3 for a deduction.
 *
 * The table is keyed by the two name sets, not by the whole union, so a write
 * cannot be declared `kind: 'read'` (or a read `kind: 'write'`) and still
 * compile. A tool missing from this table is a compile error, not a write that
 * silently falls into the stock report.
 */
export type AssistantToolHandler =
  | { kind: 'read'; risk: 0 }
  | { kind: 'write'; risk: 1 | 2 | 3 };

type AssistantToolHandlerTable = Record<
  AssistantReadToolName,
  Extract<AssistantToolHandler, { kind: 'read' }>
> &
  Record<
    AssistantExecutableToolName,
    Extract<AssistantToolHandler, { kind: 'write' }>
  >;

export const ASSISTANT_TOOL_HANDLERS = {
  sales_report: { kind: 'read', risk: 0 },
  stock_audit: { kind: 'read', risk: 0 },
  customer_insight: { kind: 'read', risk: 0 },
  inventory_search: { kind: 'read', risk: 0 },
  recipe_lookup: { kind: 'read', risk: 0 },
  theme_suggest: { kind: 'read', risk: 0 },
  menu_engineering: { kind: 'read', risk: 0 },
  price_update: { kind: 'write', risk: 2 },
  menu_item: { kind: 'write', risk: 2 },
  menu_create: { kind: 'write', risk: 1 },
  category_create: { kind: 'write', risk: 1 },
  theme_apply: { kind: 'write', risk: 1 },
  inventory_create: { kind: 'write', risk: 2 },
  stock_in: { kind: 'write', risk: 2 },
  stock_adjust: { kind: 'write', risk: 3 },
} as const satisfies AssistantToolHandlerTable;

/**
 * The read half of {@link ASSISTANT_TOOLS}, filtered from the registry.
 *
 * Derived rather than typed out a second time: a tool moving from `write` to
 * `read` in the registry must move here too, and a hand-kept list would not.
 */
export const ASSISTANT_READ_TOOLS: readonly AssistantReadToolName[] =
  ASSISTANT_TOOLS.filter(
    (name): name is AssistantReadToolName =>
      ASSISTANT_TOOL_HANDLERS[name].kind === 'read',
  );

/**
 * Upstream `tools` array.
 *
 * `additionalProperties: false` on every schema, at every depth: an argument
 * the tool never declared is an argument the model invented, and
 * `POST /assistant/execute` re-validates against this same table, so accepting
 * it in the draft and rejecting it on confirm would leave the owner with a
 * button that cannot work.
 */
export const ASSISTANT_UPSTREAM_TOOLS = ASSISTANT_TOOLS.map((name) => ({
  type: 'function' as const,
  function: {
    name,
    description: TOOL_SPECS[name].description,
    parameters: {
      type: 'object' as const,
      additionalProperties: false as const,
      ...(TOOL_SPECS[name].required.length
        ? { required: [...TOOL_SPECS[name].required] }
        : {}),
      properties: Object.fromEntries(
        Object.entries(TOOL_SPECS[name].properties).map(([key, spec]) => [
          key,
          jsonSchemaFor(spec),
        ]),
      ),
    },
  },
}));

function jsonSchemaFor(spec: ArgumentSpec): Record<string, unknown> {
  if (spec.type === 'array') {
    const items = spec.items;
    return {
      type: 'array',
      items: items === 'string' ? { type: items } : jsonSchemaFor(items),
      ...(spec.minItems === undefined ? {} : { minItems: spec.minItems }),
      maxItems: spec.maxItems,
    };
  }
  if (spec.type === 'object') {
    return {
      type: 'object',
      additionalProperties: false,
      ...(spec.required.length ? { required: [...spec.required] } : {}),
      properties: Object.fromEntries(
        Object.entries(spec.properties).map(([key, nested]) => [
          key,
          jsonSchemaFor(nested),
        ]),
      ),
    };
  }
  const schema: Record<string, unknown> = { type: spec.type };
  if ('minLength' in spec && spec.minLength !== undefined) {
    schema.minLength = spec.minLength;
  }
  if ('maxLength' in spec && spec.maxLength !== undefined) {
    schema.maxLength = spec.maxLength;
  }
  if ('minimum' in spec && spec.minimum !== undefined) {
    schema.minimum = spec.minimum;
  }
  if ('maximum' in spec && spec.maximum !== undefined) {
    schema.maximum = spec.maximum;
  }
  if ('enum' in spec && spec.enum !== undefined) {
    schema.enum = [...spec.enum];
  }
  return schema;
}

// ───────────────────────────────────────────────────────────────────────────
// Validation
// ───────────────────────────────────────────────────────────────────────────

export function isAssistantTool(name: unknown): name is AssistantToolName {
  return (
    typeof name === 'string' &&
    (ASSISTANT_TOOLS as readonly string[]).includes(name)
  );
}

export function isExecutableAssistantTool(
  name: unknown,
): name is AssistantExecutableToolName {
  return (
    typeof name === 'string' &&
    (ASSISTANT_EXECUTABLE_TOOLS as readonly string[]).includes(name)
  );
}

/** A plain JSON object — not null, not an array, not a class instance shape. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidArgs(): never {
  throw new BadRequestException('assistant.invalid_tool_args');
}

/**
 * A value read off an untrusted object, as text.
 *
 * Anything that is not a string, number or boolean becomes `''` rather than
 * `[object Object]`: `String(someObject)` would put that literal on a card the
 * owner reads, and `String(undefined)` would put the word "undefined" on it.
 */
export function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

/** The same, for a quantity: a non-numeric value reads as zero. */
export function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * A row id as the string the rest of the request speaks.
 *
 * The repositories hand back a UUID string, and the wire wants a string, so
 * this is the one place a legacy object-shaped id is normalised. It stays
 * tolerant of `{ toHexString }` so a repository that still returns the old
 * shape cannot put an empty label on a card.
 */
export function asId(value: unknown): string {
  if (typeof value === 'string') return value;
  const hex = (value as { toHexString?: unknown } | null)?.toHexString;
  return typeof hex === 'function'
    ? (value as { toHexString: () => string }).toHexString()
    : '';
}

/**
 * A nested object, at any depth.
 *
 * The same rules as the top level — closed, required keys present, every value
 * of the declared shape — because an object the top-level check skips is an
 * object nothing re-checks afterwards.
 */
function objectAccepted(spec: ObjectArgument, value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  for (const key of Object.keys(value)) {
    if (!(key in spec.properties)) return false;
  }
  for (const key of spec.required) {
    if (value[key] === undefined || value[key] === null) return false;
  }
  if (spec.exactlyOneOf) {
    let present = 0;
    for (const key of spec.exactlyOneOf) {
      const entry = value[key];
      // `null` counts as absent: a blank id is not an id.
      if (entry !== undefined && entry !== null) present += 1;
    }
    if (present !== 1) return false;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined || entry === null) continue;
    if (!argumentAccepted(spec.properties[key], entry)) return false;
  }
  return true;
}

function arrayAccepted(spec: ArrayArgument, value: unknown): boolean {
  if (!Array.isArray(value) || value.length > spec.maxItems) return false;
  const items = spec.items;
  if (items === 'string') {
    // An empty `itemIds` is no selection at all, which is caught by
    // `atLeastOneOf` as the missing key it really is.
    return value.every((entry) => typeof entry === 'string');
  }
  // An array of nested objects (`ingredients`): both ends of the bound are
  // checked, so an empty recipe list is refused rather than written as one.
  const { minItems } = spec;
  if (minItems !== undefined && value.length < minItems) return false;
  return value.every((entry) => objectAccepted(items, entry));
}

function argumentAccepted(spec: ArgumentSpec, value: unknown): boolean {
  switch (spec.type) {
    case 'string': {
      if (typeof value !== 'string') return false;
      const trimmed = value.trim();
      // Blank strings are refused, not trimmed into shape: an empty category id
      // is a missing category id, and accepting it would move the failure from
      // a 400 to a 404 halfway through a write. A minimum counts the trimmed
      // value, the length the menu DTO validates.
      if (trimmed === '') return false;
      if (spec.minLength !== undefined && trimmed.length < spec.minLength) {
        return false;
      }
      if (spec.maxLength !== undefined && value.length > spec.maxLength) {
        return false;
      }
      return spec.enum === undefined || spec.enum.includes(value);
    }
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? value >= (spec.minimum ?? -Infinity)
        : false;
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) return false;
      if (value < (spec.minimum ?? -Infinity)) return false;
      return spec.maximum === undefined || value <= spec.maximum;
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return arrayAccepted(spec, value);
    case 'object':
      return objectAccepted(spec, value);
  }
}

/**
 * Check `args` against the tool's declared schema.
 *
 * `recipe` is the one argument with a second form: which shape it is read
 * against is the caller's decision — the model path takes the propose shape,
 * the confirmed path the execute one — and it is passed in rather than looked
 * up so a payload can never be read against both at once.
 *
 * The returned object is the caller's own — `POST /assistant/execute` echoes it
 * straight back into the action draft so the object the owner confirmed is
 * byte-for-byte the one that will run, with no normalisation in between.
 */
function checkArgs(
  tool: AssistantToolName,
  args: unknown,
  recipe: ObjectArgument,
): Record<string, unknown> {
  if (!isPlainObject(args)) invalidArgs();
  const spec = TOOL_SPECS[tool];
  if (!spec) invalidArgs();

  for (const key of Object.keys(args)) {
    if (!(key in spec.properties)) invalidArgs();
  }
  for (const key of spec.required) {
    if (args[key] === undefined || args[key] === null) invalidArgs();
  }
  if (spec.atLeastOneOf && !spec.atLeastOneOf.some((key) => key in args)) {
    invalidArgs();
  }
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue;
    const declared = key === 'recipe' ? recipe : spec.properties[key];
    if (!argumentAccepted(declared, value)) invalidArgs();
  }
  return args;
}

/**
 * Validate what the MODEL proposed — the propose direction only.
 *
 * `create`, `inventoryItemId` and `createIfMissing` are refused here on
 * purpose. The model is never shown those keys, and accepting them would let a
 * model skip the owner's confirmation by emitting an execute-shaped payload
 * itself; {@link validateExecuteArgs} is the only door they may come through.
 */
export function validateToolArgs(
  tool: AssistantToolName,
  args: unknown,
): Record<string, unknown> {
  return checkArgs(tool, args, PROPOSE_RECIPE_SPEC);
}

/**
 * Validate what the CLIENT echoed back after the owner confirmed.
 *
 * Same signature and same return contract as {@link validateToolArgs} — the
 * caller's own object, not a copy — and for every tool other than `menu_item`
 * it is that function unchanged. Only the recipe has a second form: `create`
 * and the resolved ingredient ids are the owner's answers, so they are required
 * here, at every depth, and a payload missing them (or carrying a key from the
 * propose shape) is a 400.
 */
export function validateExecuteArgs(
  tool: AssistantToolName,
  args: unknown,
): Record<string, unknown> {
  if (tool !== 'menu_item') return validateToolArgs(tool, args);
  return checkArgs(tool, args, EXECUTE_RECIPE_SPEC);
}

// ───────────────────────────────────────────────────────────────────────────
// Upstream translation
// ───────────────────────────────────────────────────────────────────────────

export interface UpstreamMessage {
  role: string;
  content: string;
  /**
   * Set on a `role: 'tool'` message: the id of the call it answers (#266).
   *
   * The vendor protocol pairs a tool result with the exact call that produced
   * it, so the bounded loop echoes the id it read rather than inventing one.
   * The key stays snake_case because this object is posted verbatim.
   */
  tool_call_id?: string;
  /** Set on the assistant message that asked for tools, in the same order. */
  tool_calls?: UpstreamToolRequest[];
}

/** One `tool_calls` entry as the vendor protocol wants it echoed back. */
export interface UpstreamToolRequest {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface UpstreamToolCall {
  /**
   * The vendor's id for this call, when it sent one.
   *
   * Optional so a normalised call (and every old fixture without ids) keeps its
   * exact `{ name, rawArgs }` shape; the loop synthesises a stable id for a
   * provider that omitted it.
   */
  id?: string;
  name: string;
  rawArgs: string | Record<string, unknown>;
}

export interface AssistantUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface UpstreamReply {
  text: string;
  model?: string;
  usage?: AssistantUsage;
  /** The first tool call, kept for the single-call callers. */
  toolCall?: UpstreamToolCall;
  /** Every tool call of the turn, in provider order (#266 multi-call). */
  toolCalls?: UpstreamToolCall[];
}

/**
 * `{ role, text }` on the wire → `{ role, content }` upstream.
 *
 * The tail is kept, not the head: a client that ignores the 20-turn cap must
 * lose the oldest exchange, because the newest turn is the one the model is
 * actually answering. `null` history is read as no history rather than
 * iterated.
 */
export function buildUpstreamMessages(
  history: AssistantHistoryEntryDto[] | null | undefined,
): UpstreamMessage[] {
  return (history ?? []).slice(-ASSISTANT_HISTORY_MAX_TURNS).map((turn) => ({
    role: turn.role === 'assistant' ? 'assistant' : 'user',
    content: turn.text,
  }));
}

/**
 * A `tool_calls` entry split into its name and its still-unparsed arguments.
 *
 * Two shapes reach this point and both are accepted: the raw OpenAI entry
 * (`{ id, function: { name, arguments } }`) and the normalised
 * {@link UpstreamToolCall} this module produced from it. `null` means the value
 * is not a tool call at all.
 */
function toolCallParts(call: unknown): {
  id: unknown;
  name: unknown;
  rawArgs: unknown;
} | null {
  if (!isPlainObject(call)) return null;
  const fn = isPlainObject(call.function) ? call.function : call;
  return { id: call.id, name: fn.name, rawArgs: fn.arguments ?? fn.rawArgs };
}

/**
 * One `tool_calls` entry, normalised.
 *
 * Nothing is validated here: an unknown name or unparsable JSON is the caller's
 * decision (`parseToolCall`) and gets its own status code. This only normalises
 * the two shapes a provider may send — `function.arguments` as a JSON string
 * (the OpenAI shape) or already as an object.
 */
function readToolCall(raw: unknown): UpstreamToolCall | undefined {
  const parts = toolCallParts(raw);
  if (!parts || typeof parts.name !== 'string' || parts.name === '') {
    return undefined;
  }
  const { rawArgs } = parts;
  if (typeof rawArgs === 'string' || isPlainObject(rawArgs)) {
    return {
      ...(typeof parts.id === 'string' && parts.id !== ''
        ? { id: parts.id }
        : {}),
      name: parts.name,
      rawArgs,
    };
  }
  return undefined;
}

/**
 * The upstream answer, narrowed to what this endpoint puts on the wire.
 *
 * Anything that is not a recognisable chat completion — an HTML error page, a
 * vendor-specific envelope, a refusal with no message — is a broken upstream
 * and becomes `assistant.ai_upstream_error`, because the alternative is
 * returning a reply with no text at all.
 */
export function readUpstreamReply(body: unknown): UpstreamReply {
  const broken = 'assistant.ai_upstream_error';
  if (!isPlainObject(body)) {
    throw new BadGatewayException(broken);
  }
  const choices = Array.isArray(body.choices) ? body.choices : null;
  if (!choices || choices.length === 0) {
    throw new BadGatewayException(broken);
  }
  const choice: unknown = choices[0];
  if (!isPlainObject(choice) || !isPlainObject(choice.message)) {
    throw new BadGatewayException(broken);
  }

  const message = choice.message;
  const content = message.content;
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const calls = rawCalls.flatMap((raw) => {
    const call = readToolCall(raw);
    return call ? [call] : [];
  });
  const toolCall = calls[0];

  const reply: UpstreamReply = {
    text: typeof content === 'string' ? content.trim() : '',
    ...(typeof body.model === 'string' ? { model: body.model } : {}),
    ...(isPlainObject(body.usage) ? { usage: readUsage(body.usage) } : {}),
    ...(toolCall ? { toolCall } : {}),
    // Only when there is something to say: a prose answer must not grow an
    // empty array on the wire.
    ...(calls.length > 0 ? { toolCalls: calls } : {}),
  };
  return reply;
}

function readToken(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function readUsage(raw: Record<string, unknown>): AssistantUsage {
  return {
    promptTokens: readToken(raw.prompt_tokens),
    completionTokens: readToken(raw.completion_tokens),
    totalTokens: readToken(raw.total_tokens),
  };
}

/**
 * One `tool_calls` entry as `{ tool, args }`, already validated.
 *
 * Order matters: the name is checked first, so a model that invents a tool gets
 * `assistant.invalid_tool` rather than an argument error about a schema it was
 * never shown.
 */
export function parseToolCall(call: unknown): {
  tool: AssistantToolName;
  args: Record<string, unknown>;
} {
  const parts = toolCallParts(call);
  if (!parts || !isAssistantTool(parts.name)) {
    throw new BadRequestException('assistant.invalid_tool');
  }
  const { rawArgs } = parts;
  let args: unknown;
  if (typeof rawArgs === 'string') {
    try {
      args = JSON.parse(rawArgs);
    } catch {
      return invalidArgs();
    }
  } else {
    args = rawArgs;
  }
  if (!isPlainObject(args)) invalidArgs();
  return { tool: parts.name, args: validateToolArgs(parts.name, args) };
}

// ───────────────────────────────────────────────────────────────────────────
// Report and action shapes (the wire half of `data`)
// ───────────────────────────────────────────────────────────────────────────

export interface AssistantReportMetric {
  label: string;
  value: string;
  delta?: string;
  tone?: 'up' | 'down' | 'flat';
}

export interface AssistantReportRow {
  label: string;
  value: string;
  share: number;
}

export interface AssistantReport {
  title: string;
  period: string;
  metrics: AssistantReportMetric[];
  rows?: AssistantReportRow[];
  footer?: string;
  /** ISO timestamp of the instant the card's numbers were computed. */
  generatedAt: string;
  /**
   * W0-06: present only when the read stopped before the whole window. A card
   * that is truncated says so and prints `totalRows`, never "the whole period".
   */
  truncated?: boolean;
  totalRows?: number;
}

export interface AssistantActionChange {
  label: string;
  from?: string;
  to: string;
}

/**
 * The recipe as the owner sees it on the confirmation card.
 *
 * Resolve-then-show: every ingredient carries whether it matched a pantry row,
 * and an unmatched name is `null` rather than an error — the owner, not the
 * model, decides whether that name becomes a new ingredient. `currentStock`,
 * `baseUnit` and `unitPrice` are the stored row's numbers, never the model's.
 */
export interface AssistantDraftRecipe {
  suggested: boolean;
  reason: string;
  ingredients: {
    name: string;
    qty: number;
    unit: string;
    matched: boolean;
    inventoryItemId: string | null;
    currentStock: number;
    baseUnit: string;
    unitPrice: number;
  }[];
}

/**
 * How long a proposal stays confirmable, and the phrase an L3 write demands.
 *
 * Both are part of the wire contract (§3.3 / §3.4): the client shows the expiry
 * and, for a level-3 action, asks the owner to type exactly this phrase. The
 * phrase lives here, next to the builders that publish it, so server and client
 * cannot disagree about what "confirmed" means.
 */
export const ASSISTANT_ACTION_TTL_MS = 5 * 60_000;
export const ASSISTANT_CONFIRMATION_TEXT = 'تأیید می‌کنم';

/**
 * Bounds of the bounded agent loop (#266 / W1-02).
 *
 * `ASSISTANT_MAX_STEPS` (documented default 3) caps how many tool executions
 * one question may run before the answer is returned as truncated. The ceiling
 * is this module's own guard: an operator typo of 1000 must not turn one owner
 * question into a thousand tool calls.
 */
export const ASSISTANT_MAX_STEPS_DEFAULT = 3;
export const ASSISTANT_MAX_STEPS_CEILING = 6;

/**
 * Characters of one tool result handed back to the model.
 *
 * The card the owner sees is built from the full result; only the copy that
 * goes into the next prompt is capped, so a large pantry cannot blow the
 * context budget of a single question. A cut result is marked in the text and
 * on the answer's `truncated` flag.
 */
export const ASSISTANT_TOOL_RESULT_MAX_CHARS = 6000;

/**
 * Appended to the answer when the loop stopped at its step cap.
 *
 * Persian by design like the card labels: it is the assistant speaking to the
 * owner, not an application error passing through the envelope. The structured
 * `truncated: true` is the machine-readable half.
 */
export const ASSISTANT_LOOP_TRUNCATED_NOTE =
  'به سقف گام‌های ابزار رسیدم؛ پاسخ ممکن است کامل نباشد.';

/**
 * Appended when the answer's time budget ran out before the loop finished.
 *
 * Separate from the step-cap note on purpose: "no more steps" and "no more
 * time" are different truths, and a clipped report is neither.
 */
export const ASSISTANT_LOOP_TIMEOUT_NOTE =
  'زمان پاسخ به پایان رسید؛ پاسخ ممکن است کامل نباشد.';

/** A draft before the service stamps its per-turn `actionId`. */
export type AssistantActionProposal = Omit<AssistantActionDraft, 'actionId'>;

export interface AssistantActionDraft {
  /**
   * The server-generated idempotency key of this proposal.
   *
   * Echoed back on `POST /assistant/execute` to claim this exact turn, so the
   * same confirmation can never apply twice. See `docs/05-api/assistant-tools.md`
   * §3 and §6.
   */
  actionId: string;
  tool: AssistantToolName;
  title: string;
  description: string;
  changes: AssistantActionChange[];
  /** Echoed verbatim; the exact object `POST /assistant/execute` will re-check. */
  args: Record<string, unknown>;
  /**
   * 1 low, 2 medium, 3 sensitive.
   *
   * {@link ASSISTANT_TOOL_HANDLERS} holds the tool's maximum; a builder may
   * lower it for a harmless direction — `stock_adjust` proposes 2 for an
   * increase and 3 for a deduction.
   */
  risk: 1 | 2 | 3;
  /** ISO timestamp: five minutes after the proposal was built. */
  expiresAt: string;
  /**
   * Present IFF `risk` is 3.
   *
   * The owner must send this exact phrase back on confirm; it is a deliberate
   * second act, not an identity check (§3.4).
   */
  confirmationText?: string;
  /**
   * Present IFF the proposal carried `args.recipe`.
   *
   * `args` still holds the propose payload: the client — not the server — turns
   * it into the execute shape once the owner has ticked the boxes.
   */
  recipe?: AssistantDraftRecipe;
}

/**
 * Card labels.
 *
 * These are the assistant's own output, not application messages: they never
 * pass through the envelope's `message`, and the owner reads them inside the
 * Persian dashboard the whole product is designed for (`frontend/AGENTS.md` §14
 * — the dashboard is Persian by design). The envelope messages and error keys
 * are the `assistant.*` i18n entries in `src/i18n/{fa,en}/assistant.json`; this
 * table is deliberately separate so adding a card label cannot break the i18n
 * catalogue spec.
 */
const LABEL = {
  sales: 'گزارش فروش',
  revenue: 'فروش کل',
  orders: 'تعداد سفارش',
  averageOrder: 'میانگین هر سفارش',
  bestSellers: 'پرفروش‌ترین آیتم‌ها',
  stock: 'بررسی موجودی',
  stockValue: 'ارزش موجودی',
  runningOut: 'اقلام رو به اتمام',
  stockedItems: 'اقلام انبار',
  customers: 'تحلیل مشتری‌ها',
  activeCustomers: 'مشتری‌های فعال',
  returningCustomers: 'مشتری‌های بازگشتی',
  perCustomer: 'میانگین فروش هر مشتری',
  topCustomers: 'پرفروش‌ترین مشتری‌ها',
  priceChange: 'تغییر قیمت',
  priceChangeBody:
    'پس از تأیید شما، قیمت این آیتم‌ها به‌روزرسانی می‌شود. قیمت جدید از قیمت فعلی محاسبه می‌شود، نه از عددی که دستیار پیشنهاد داده است.',
  newItem: 'افزودن آیتم منو',
  newItemBody:
    'پس از تأیید شما، این آیتم به دسته‌بندی «{category}» اضافه می‌شود.',
  name: 'نام',
  price: 'قیمت',
  category: 'دسته‌بندی',
  inventorySearch: 'جست‌وجوی انبار',
  recipeCard: 'رسپی آیتم',
  recipeStatus: 'رسپی',
  recipePresent: 'دارد',
  recipeAbsent: 'ندارد',
  ingredientCount: 'تعداد مواد اولیه',
  recipeCost: 'هزینه تمام‌شده',
  themeSuggest: 'پیشنهاد قالب',
  recommended: 'پیشنهاد',
  /** The `menu_item` recipe row: a label and one of the two `to` values. */
  recipe: 'رسپی',
  recipeCreated: 'ایجاد می‌شود',
  recipeNotCreated: 'ایجاد نمی‌شود',
  today: 'امروز',
  /** Shown instead of a delta when the comparison window was not fully read. */
  partialWindow:
    'بازه قبلی به‌طور کامل خوانده نشد، بنابراین درصد تغییر نمایان داده نمی‌شود.',
  menu: 'منو',
  theme: 'قالب',
  description: 'توضیحات',
  language: 'زبان پیش‌فرض',
  item: 'ماده اولیه',
  unit: 'واحد',
  qty: 'مقدار',
  unitPrice: 'قیمت هر واحد',
  minStock: 'حداقل موجودی',
  batchNumber: 'شماره بچ',
  expiryDate: 'تاریخ انقضا',
  notes: 'یادداشت',
  delta: 'تغییر موجودی',
  unitCost: 'بهای هر واحد',
  newMenu: 'ایجاد منو',
  newMenuBody: 'پس از تأیید شما، این منو برای کسب‌وکار شما ساخته می‌شود.',
  newCategory: 'افزودن دسته‌بندی',
  newCategoryBody:
    'پس از تأیید شما، این دسته‌بندی به منوی «{menu}» اضافه می‌شود.',
  applyTheme: 'تغییر قالب منو',
  applyThemeBody:
    'پس از تأیید شما، قالب منوی «{menu}» به «{theme}» تغییر می‌کند.',
  newIngredient: 'افزودن ماده اولیه',
  newIngredientBody: 'پس از تأیید شما، این ماده اولیه به انبار اضافه می‌شود.',
  stockIn: 'ثبت خرید',
  stockInBody: 'پس از تأیید شما، این مقدار به موجودی انبار اضافه می‌شود.',
  stockAdjust: 'اصلاح موجودی',
  stockAdjustBody: 'پس از تأیید شما، موجودی این ماده اولیه اصلاح می‌شود.',
  menuEngineering: 'مهندسی منو',
  analyzedItems: 'آیتم‌های تحلیل‌شده',
  medianUnits: 'میانه فروش هر آیتم',
  medianMargin: 'میانه حاشیه سود',
  margin: 'حاشیه سود',
  cost: 'هزینه',
  costUnknown: 'نامشخص',
  unitsSold: 'فروش',
} as const;

/**
 * Persian names for every menu theme.
 *
 * `Record<MenuThemeId, …>` rather than a lookup that falls back to `''`: a
 * new theme added to `MENU_THEMES` fails to compile here, and a theme the
 * card cannot name is a theme the card cannot recommend. The strings match
 * `frontend/src/features/menu/themes.ts`, so the rail and the card say the same
 * thing about the same theme.
 */
const THEME_LABEL: Record<MenuThemeId, string> = {
  classic: 'کلاسیک',
  midnight: 'نیمه‌شب',
  garden: 'باغ',
  ocean: 'اقیانوس',
  blossom: 'شکوفه',
  sunset: 'غروب',
};

/** One line per theme, used when the caller supplied no rationale of its own. */
const THEME_BLURB: Record<MenuThemeId, string> = {
  classic: 'روشن و گرم؛ مناسب رستوران‌های سنتی و خانوادگی',
  midnight: 'تیره و مدرن؛ مناسب کافه‌ها و رستوران‌های لوکس',
  garden: 'سبز و تازه؛ مناسب کافه‌های گیاهی و فروشگاه‌های ارگانیک',
  ocean: 'آبی و آرام؛ مناسب غذای دریایی، فست‌فود ساحلی و کافه‌های خنک',
  blossom: 'صورتی و لطیف؛ مناسب دسر، شیرینی، بستنی و گل‌فروشی‌ها',
  sunset: 'نارنجی و پرانرژی؛ مناسب برگر، فست‌فود و غذای خیابانی',
};

/**
 * A theme id as the owner reads it, or the raw text when it is not one of ours.
 *
 * The card never invents a theme name: an id the menu module knows is mapped
 * through {@link THEME_LABEL}, anything else is echoed as the model wrote it so
 * a malformed proposal is visible rather than silently relabelled.
 */
function themeLabelOf(value: unknown): string {
  const id = asText(value);
  return (MENU_THEMES as readonly string[]).includes(id)
    ? THEME_LABEL[id as MenuThemeId]
    : id;
}

/**
 * The shared tail of every proposal: `risk` and its expiry, plus the L3 phrase.
 *
 * One helper because a second implementation of "five minutes from now" is a
 * second answer to when a proposal dies. `confirmationText` is emitted only for
 * risk 3 — a lower-risk card must not carry a phrase the server will not ask for.
 */
function draftMeta(
  risk: 1 | 2 | 3,
  now?: Date,
): Pick<AssistantActionProposal, 'risk' | 'expiresAt' | 'confirmationText'> {
  return {
    risk,
    expiresAt: new Date(
      (now ?? new Date()).getTime() + ASSISTANT_ACTION_TTL_MS,
    ).toISOString(),
    ...(risk === 3 ? { confirmationText: ASSISTANT_CONFIRMATION_TEXT } : {}),
  };
}

// ───────────────────────────────────────────────────────────────────────────
// Proposal binding (W0-03)
// ───────────────────────────────────────────────────────────────────────────

/** Deterministic JSON: object keys sorted, array order preserved. */
function stableStringify(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>)
    .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
    .sort();
  return `{${keys
    .map(
      (key) =>
        `${JSON.stringify(key)}:${stableStringify(
          (value as Record<string, unknown>)[key],
        )}`,
    )
    .join(',')}}`;
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * The hash stored on a proposal turn and recomputed from the echoed args.
 *
 * `recipe` is excluded: the owner chooses `create` and `inventoryItemId` after
 * seeing the card, so those keys are allowed to differ between propose and
 * execute. The recipe itself is bound separately below.
 */
export function canonicalArgsHash(args: Record<string, unknown>): string {
  const rest: Record<string, unknown> = { ...args };
  delete rest.recipe;
  return digest(stableStringify(rest));
}

/** The only part of a recipe ingredient the owner may not change. */
export interface RecipeTriple {
  name: string;
  qty: number;
  unit: string;
}

/** Read the propose and execute ingredient shapes down to their bound triple. */
export function recipeTriples(ingredients: unknown): RecipeTriple[] {
  if (!Array.isArray(ingredients)) return [];
  return ingredients.flatMap((item): RecipeTriple[] => {
    if (!isPlainObject(item)) return [];
    const { name, qty, unit } = item;
    if (
      typeof name !== 'string' ||
      typeof qty !== 'number' ||
      !Number.isFinite(qty) ||
      typeof unit !== 'string'
    ) {
      return [];
    }
    return [{ name, qty, unit }];
  });
}

/** Order-independent hash of the proposed ingredient set. */
export function canonicalRecipeHash(ingredients: unknown): string {
  const triples = recipeTriples(ingredients)
    .map(({ name, qty, unit }) => JSON.stringify([name, qty, unit]))
    .sort();
  return digest(JSON.stringify(triples));
}

function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('en-US').format(value);
}

/**
 * The card's window: exactly `days` LOCAL calendar dates ending on `now`'s
 * local day. A UTC slice plus `now - days*24h` printed eight dates for `days=7`
 * and shifted the label by one outside UTC — the same 7×24h mistake the read
 * itself stopped making in W0-05.
 */
function periodOf(now: Date, days: number): string {
  const today = startOfLocalDay(now);
  return `${localDayKey(addLocalDays(today, -(days - 1)))} تا ${localDayKey(
    today,
  )}`;
}

/**
 * Percentage change against the previous window.
 *
 * `null` when the comparison window was not fully read, and `undefined` when
 * the previous window was zero while this one is not: there is no honest
 * percentage to print for "grew from nothing", and inventing one is the exact
 * kind of number the assistant must never make up.
 */
function deltaOf(
  current: number,
  previous: number | null,
): { delta: string; tone: 'up' | 'down' | 'flat' } | undefined {
  if (previous === null || previous === 0) return undefined;
  const change = (current - previous) / previous;
  const rounded = Math.round(change * 100);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return {
    delta: `${sign}${Math.abs(rounded)}%`,
    tone: rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat',
  };
}

function withDelta(
  label: string,
  value: number,
  previous: number | null,
): AssistantReportMetric {
  const delta = deltaOf(value, previous);
  return {
    label,
    value: formatAmount(value),
    ...(delta ?? {}),
  };
}

/** Bars are relative to the largest row of the same list, per the wire. */
function shareRows(
  rows: { label: string; value: number }[],
): AssistantReportRow[] {
  const max = rows.reduce((acc, row) => Math.max(acc, row.value), 0);
  return rows.map((row) => ({
    label: row.label,
    value: formatAmount(row.value),
    share: max > 0 ? Math.round((row.value / max) * 100) : 0,
  }));
}

function shareOf(value: number, max: number): number {
  return max > 0 ? Math.round((value / max) * 100) : 0;
}

export interface SalesReportInput {
  /** The days the read actually covered (the reports clamp is authoritative). */
  days: number;
  /** What the model asked for; larger than `days` means a truncated window. */
  requestedDays?: number;
  now: Date;
  revenue: number;
  orders: number;
  previousRevenue: number | null;
  previousOrders: number | null;
  topItems: { label: string; value: number }[];
  /** False when the read stopped before covering the previous window. */
  windowComplete: boolean;
}

export function buildSalesReport(input: SalesReportInput): AssistantReport {
  const comparable = input.windowComplete;
  const revenue = withDelta(
    LABEL.revenue,
    input.revenue,
    comparable ? input.previousRevenue : null,
  );
  const orders = withDelta(
    LABEL.orders,
    input.orders,
    comparable ? input.previousOrders : null,
  );
  const average = input.orders > 0 ? input.revenue / input.orders : 0;

  const report: AssistantReport = {
    title: LABEL.sales,
    period: periodOf(input.now, input.days),
    metrics: [
      revenue,
      orders,
      { label: LABEL.averageOrder, value: formatAmount(average) },
    ],
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
  const rows = shareRows(input.topItems);
  if (rows.length > 0) report.rows = rows;
  if (!comparable) report.footer = LABEL.partialWindow;
  if (input.requestedDays !== undefined && input.requestedDays > input.days) {
    report.truncated = true;
    report.totalRows = input.requestedDays;
    const note = `فقط ${input.days} ردیف از ${input.requestedDays} نمایش داده شد.`;
    report.footer = report.footer ? `${report.footer} ${note}` : note;
  }
  return report;
}

export interface StockReportInput {
  lowStock: { label: string; value: string; qty: number }[];
  expiring: number;
  totalValue: number;
  itemCount: number;
  now?: Date;
}

export function buildStockReport(input: StockReportInput): AssistantReport {
  const maxQty = input.lowStock.reduce((acc, row) => Math.max(acc, row.qty), 0);
  const report: AssistantReport = {
    title: LABEL.stock,
    period: LABEL.today,
    metrics: [
      { label: LABEL.stockValue, value: formatAmount(input.totalValue) },
      { label: LABEL.runningOut, value: formatAmount(input.lowStock.length) },
      { label: LABEL.stockedItems, value: formatAmount(input.itemCount) },
    ],
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
  if (input.lowStock.length > 0) {
    report.rows = input.lowStock.map((row) => ({
      label: row.label,
      value: row.value,
      share: shareOf(row.qty, maxQty),
    }));
  }
  report.footer =
    input.lowStock.length > 0
      ? `${input.expiring} ماده اولیه تا ۳۰ روز آینده منقضی می‌شود.`
      : `هیچ ماده اولیه‌ای رو به اتمام نیست. ${input.expiring} مورد در ۳۰ روز آینده منقضی می‌شود.`;
  return report;
}

export interface InventorySearchInput {
  /**
   * One pantry row per match.
   *
   * `label` is the stored name and `baseUnit` the unit the stock is kept in, so
   * the printed value is the owner's own number rather than a converted one.
   * `low` is the caller's answer to "is this row at or under its reorder
   * point", so this card never re-derives a threshold.
   */
  items: { label: string; qty: number; baseUnit: string; low: boolean }[];
  now?: Date;
  /** W0-06: the read stopped early; `totalRows` is the whole pantry count. */
  truncated?: boolean;
  totalRows?: number;
  /**
   * Whole-read counts, when `items` is already capped.
   *
   * Default to the rows themselves, so a caller that hands over every row needs
   * nothing new; a caller that capped the read passes the real totals here.
   */
  itemCount?: number;
  lowCount?: number;
}

/**
 * Rows a stored inventory_search card keeps.
 *
 * The card is stored as JSON on the turn and re-read with the whole thread, so
 * one row per pantry item turns a large catalog into a payload loaded on every
 * conversation read. Fifty rows keep the stored card in the low kilobytes while
 * the metrics and the footer still describe the whole pantry.
 */
export const INVENTORY_SEARCH_ROW_LIMIT = 50;

export function buildInventorySearchReport(
  input: InventorySearchInput,
): AssistantReport {
  const items = input.items.slice(0, INVENTORY_SEARCH_ROW_LIMIT);
  const itemCount = input.itemCount ?? input.items.length;
  const lowCount =
    input.lowCount ?? input.items.filter((row) => row.low).length;
  // Same bar rule as the stock card: relative to the largest row of this list,
  // which is a comparison of magnitudes rather than of units.
  const maxQty = items.reduce((acc, row) => Math.max(acc, row.qty), 0);
  const report: AssistantReport = {
    title: LABEL.inventorySearch,
    period: LABEL.today,
    metrics: [
      { label: LABEL.stockedItems, value: formatAmount(itemCount) },
      { label: LABEL.runningOut, value: formatAmount(lowCount) },
    ],
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
  if (items.length > 0) {
    report.rows = items.map((row) => ({
      label: row.label,
      value: `${row.qty} ${row.baseUnit}`.trim(),
      share: shareOf(row.qty, maxQty),
    }));
  }
  report.footer = `${itemCount} قلم در انبار پیدا شد و ${lowCount} مورد آن رو به اتمام است.`;
  if (input.truncated && input.totalRows !== undefined) {
    report.truncated = true;
    report.totalRows = input.totalRows;
    report.footer = `${report.footer} فقط ${items.length} ردیف از ${input.totalRows} نمایش داده شد.`;
  }
  return report;
}

export interface CustomerInsightInput {
  /** The days the read actually covered. */
  days: number;
  requestedDays?: number;
  now: Date;
  activeCustomers: number;
  returningCustomers: number;
  revenue: number;
  previousActiveCustomers: number | null;
  topCustomers: { label: string; value: number }[];
  windowComplete: boolean;
}

export function buildCustomerInsight(
  input: CustomerInsightInput,
): AssistantReport {
  const perCustomer =
    input.activeCustomers > 0 ? input.revenue / input.activeCustomers : 0;
  const report: AssistantReport = {
    title: LABEL.customers,
    period: periodOf(input.now, input.days),
    metrics: [
      withDelta(
        LABEL.activeCustomers,
        input.activeCustomers,
        input.windowComplete ? input.previousActiveCustomers : null,
      ),
      {
        label: LABEL.returningCustomers,
        value: formatAmount(input.returningCustomers),
      },
      { label: LABEL.perCustomer, value: formatAmount(perCustomer) },
    ],
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
  const rows = shareRows(input.topCustomers);
  if (rows.length > 0) report.rows = rows;
  if (!input.windowComplete) report.footer = LABEL.partialWindow;
  if (input.requestedDays !== undefined && input.requestedDays > input.days) {
    report.truncated = true;
    report.totalRows = input.requestedDays;
    const note = `فقط ${input.days} ردیف از ${input.requestedDays} نمایش داده شد.`;
    report.footer = report.footer ? `${report.footer} ${note}` : note;
  }
  return report;
}

export interface RecipeLookupInput {
  /** The menu item's name, as the owner wrote it. */
  itemName: string;
  hasRecipe: boolean;
  /**
   * One line per stored ingredient.
   *
   * `cost` is the live FIFO cost of that line for one serving, from
   * `RecipeService.getRecipeCost` — never the purchase price of a batch, and
   * never the model's arithmetic.
   */
  ingredients: { label: string; qty: number; unit: string; cost: number }[];
  /** Σ line cost for one serving. */
  totalCost: number;
  now?: Date;
}

export function buildRecipeLookupReport(
  input: RecipeLookupInput,
): AssistantReport {
  const count = input.ingredients.length;
  const report: AssistantReport = {
    title: LABEL.recipeCard,
    period: LABEL.today,
    metrics: [
      {
        label: LABEL.recipeStatus,
        value: input.hasRecipe ? LABEL.recipePresent : LABEL.recipeAbsent,
      },
      { label: LABEL.ingredientCount, value: formatAmount(count) },
      { label: LABEL.recipeCost, value: formatAmount(input.totalCost) },
    ],
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
  if (count > 0) {
    // The bar is scaled by each line's cost — the one quantity every line of a
    // recipe shares — while the printed value stays the cook's own qty and
    // unit, which are not comparable from one ingredient to the next.
    const maxCost = input.ingredients.reduce(
      (acc, row) => Math.max(acc, row.cost),
      0,
    );
    report.rows = input.ingredients.map((row) => ({
      label: row.label,
      value: `${row.qty} ${row.unit}`.trim(),
      share: shareOf(row.cost, maxCost),
    }));
  }
  report.footer = input.hasRecipe
    ? `رسپی «${input.itemName}» با ${count} ماده اولیه ثبت شده است.`
    : `برای «${input.itemName}» هنوز رسپی ثبت نشده است.`;
  return report;
}

export interface ThemeSuggestionInput {
  recommended: MenuThemeId;
  /**
   * The model's own one-line rationale per theme.
   *
   * Anything it left out falls back to the card's own Persian line, so a metric
   * is never blank: a theme the owner cannot read the case for is a theme the
   * owner will not pick.
   */
  rationales?: Partial<Record<MenuThemeId, string>>;
  now?: Date;
}

export function buildThemeSuggestionReport(
  input: ThemeSuggestionInput,
): AssistantReport {
  const metrics: AssistantReportMetric[] = MENU_THEMES.map((theme) => {
    const metric: AssistantReportMetric = {
      label: THEME_LABEL[theme],
      value: input.rationales?.[theme] || THEME_BLURB[theme],
    };
    // A metric has no selected state, so the recommendation is tagged in the
    // delta slot — the one place the card renders a short note beside a value.
    if (theme === input.recommended) {
      metric.delta = LABEL.recommended;
      metric.tone = 'up';
    }
    return metric;
  });
  return {
    title: LABEL.themeSuggest,
    period: LABEL.today,
    metrics,
    footer: `پیشنهاد: ${THEME_LABEL[input.recommended]}`,
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}

/**
 * Short class names for the matrix card.
 *
 * The long, explanatory sentences stay in `reports/menu-engineering.ts`: this
 * is the owner-facing label on a card, so it lives beside the other card labels
 * and never in the i18n error catalogue.
 */
const MENU_CLASS_LABEL: Record<MenuEngineeringClass, string> = {
  star: 'ستاره',
  plowhorse: 'اسب کار',
  puzzle: 'معما',
  dog: 'سگ',
};

/**
 * Rows a stored menu_engineering card keeps.
 *
 * The analysis itself is capped at `MENU_ENGINEERING_ROW_CAP` (200, in
 * `reports/menu-engineering.ts`), but the card is stored as JSON on the turn
 * and re-read with the whole thread: twenty rows keep that payload small while
 * `totalRows` and the footer still describe the whole menu.
 */
export const MENU_ENGINEERING_CARD_ROW_LIMIT = 20;

export interface MenuEngineeringReportInput {
  /** The analysis returned by `ReportsService.getMenuEngineering`. */
  matrix: MenuEngineeringReport;
  /**
   * What the model asked for; larger than `matrix.range.days` means the
   * reports clamp shortened the window (the sales_report disclosure).
   */
  requestedDays?: number;
  now?: Date;
}

/** One item's line: class, live price, recipe cost, margin percent, units. */
function menuEngineeringRowText(row: MenuEngineeringRow): string {
  const cost = row.costKnown ? formatAmount(row.unitCost) : LABEL.costUnknown;
  return [
    MENU_CLASS_LABEL[row.classification],
    `${LABEL.price} ${formatAmount(row.sellingPrice)}`,
    `${LABEL.cost} ${cost}`,
    `${LABEL.margin} ${row.marginPercent}%`,
    `${row.unitsSold} ${LABEL.unitsSold}`,
  ].join(' · ');
}

/**
 * The `menu_engineering` card: metrics, per-item text rows and the class
 * legend.
 *
 * This is the text alternative of the matrix - every class, cost and margin is
 * written out per row, and the footer states the medians the classes are
 * relative to, so the model (and the owner) never reads a class as absolute.
 * The bar of a row is its units sold against the best-selling item.
 */
export function buildMenuEngineeringReport(
  input: MenuEngineeringReportInput,
): AssistantReport {
  const { matrix } = input;
  const rows = matrix.rows.slice(0, MENU_ENGINEERING_CARD_ROW_LIMIT);
  const maxUnits = matrix.rows.reduce(
    (max, row) => Math.max(max, row.unitsSold),
    0,
  );
  const medianUnits = formatAmount(matrix.medianUnitsSold);
  const medianMargin = formatAmount(matrix.medianMargin);
  const report: AssistantReport = {
    title: LABEL.menuEngineering,
    period: `${matrix.range.from} تا ${matrix.range.to}`,
    metrics: [
      { label: LABEL.analyzedItems, value: formatAmount(matrix.totalRows) },
      { label: LABEL.medianUnits, value: medianUnits },
      { label: LABEL.medianMargin, value: medianMargin },
    ],
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
  if (rows.length > 0) {
    report.rows = rows.map((row) => ({
      label: row.name,
      value: menuEngineeringRowText(row),
      share: shareOf(row.unitsSold, maxUnits),
    }));
  }
  const footer = [
    // The unit margin is Toman while a row prints its margin as a percent:
    // say the unit rather than leaving one bare number next to the other.
    `میانه فروش ${medianUnits} و میانه حاشیه سود ${medianMargin} تومان است.`,
    'ستاره: پرفروش و پرسود · اسب کار: پرفروش و کم‌سود · معما: کم‌فروش و پرسود · سگ: کم‌فروش و کم‌سود.',
  ];
  if (rows.length < matrix.totalRows) {
    report.truncated = true;
    report.totalRows = matrix.totalRows;
    footer.push(
      `فقط ${rows.length} ردیف از ${matrix.totalRows} نمایش داده شد.`,
    );
  }
  // The reports clamp is authoritative: a request it shortened says so, the
  // same way sales_report does, instead of presenting 30 days as the asked range.
  if (
    input.requestedDays !== undefined &&
    input.requestedDays > matrix.range.days
  ) {
    report.truncated = true;
    report.totalRows = input.requestedDays;
    footer.push(
      `فقط ${matrix.range.days} روز از ${input.requestedDays} روز نمایش داده شد.`,
    );
  }
  report.footer = footer.join(' ');
  return report;
}

/**
 * `sales_report`: the card's money comes from the trend's daily buckets.
 *
 * `summary.revenue.total` is all-time and is deliberately never read here —
 * reading it would make the assistant and the dashboard disagree for the same
 * window. The bounded aggregates are complete walks, not paginated samples, so
 * the delta is always comparable.
 */
export function salesReportInputFromOverview(
  overview: ReportsOverviewResponse,
  days: number,
  now: Date,
  requestedDays?: number,
): SalesReportInput {
  const trend = overview.sales?.trend;
  const points = trend?.points ?? [];
  return {
    days,
    requestedDays,
    now,
    revenue: points.reduce((sum, point) => sum + point.revenue, 0),
    orders: points.reduce((sum, point) => sum + point.orders, 0),
    previousRevenue: trend?.previous.revenue ?? null,
    previousOrders: trend?.previous.orders ?? null,
    topItems: (overview.breakdowns?.topItems ?? []).map((item) => ({
      label: item.name,
      value: item.revenue,
    })),
    windowComplete: requestedDays === undefined || requestedDays <= days,
  };
}

/** `customer_insight`: verbatim reports counts; no second aggregation. */
export function customerInsightInputFromReport(
  insight: ReportsCustomerInsight,
  now: Date,
  requestedDays?: number,
): CustomerInsightInput {
  return {
    days: insight.days,
    requestedDays,
    now,
    activeCustomers: insight.activeCustomers,
    returningCustomers: insight.returningCustomers,
    revenue: insight.revenue,
    previousActiveCustomers: insight.previousActiveCustomers,
    topCustomers: insight.topCustomers,
    windowComplete:
      requestedDays === undefined || requestedDays <= insight.days,
  };
}

/** `stock_audit`: the inventory section of one overview read, most urgent first. */
export function stockReportInputFromOverview(
  overview: ReportsOverviewResponse,
): StockReportInput {
  const inventory = overview.inventory;
  const lowStock = [...(inventory?.lowStock ?? [])]
    .map((row) => ({
      label: row.name,
      value: `${row.currentStock} ${row.baseUnit}`.trim(),
      qty: row.currentStock,
    }))
    .sort((left, right) => left.qty - right.qty);
  return {
    lowStock,
    expiring: inventory?.expiringCount ?? 0,
    totalValue: inventory?.totalValue ?? 0,
    // The pantry's total, not the alert list — otherwise "stocked items"
    // would just repeat "running out" and no longer be the dashboard's number.
    itemCount: inventory?.itemCount ?? 0,
  };
}

export interface PriceActionRow {
  label: string;
  from: number;
  to: number;
  /**
   * Recipe unit cost of one unit, when the caller priced it.
   *
   * `undefined` means the cost is unknown (no recipe) or was not previewed
   * (the plan cannot serve the analysis): the card then omits the margin row
   * instead of inventing a 100% margin from a zero cost.
   */
  unitCost?: number;
}

export interface PriceActionInput {
  args: Record<string, unknown>;
  /** One row per target item, priced by the caller from the STORED row. */
  rows: PriceActionRow[];
  now?: Date;
}

/** Percent margin of one unit at `price`, one decimal (the reports rounding). */
export function marginPercentOf(price: number, unitCost: number): number {
  if (price <= 0) return 0;
  return Math.round(((price - unitCost) / price) * 1000) / 10;
}

export function buildPriceAction(
  input: PriceActionInput,
): AssistantActionProposal {
  return {
    tool: 'price_update',
    title: LABEL.priceChange,
    description: LABEL.priceChangeBody,
    changes: input.rows.flatMap((row) => [
      {
        label: row.label,
        from: formatAmount(row.from),
        to: formatAmount(row.to),
      },
      // Margin impact from the slice-A unit cost: the same percent the
      // reports card prints, before and after this change.
      ...(row.unitCost === undefined
        ? []
        : [
            {
              label: `${LABEL.margin} ${row.label}`,
              from: `${marginPercentOf(row.from, row.unitCost)}%`,
              to: `${marginPercentOf(row.to, row.unitCost)}%`,
            },
          ]),
    ]),
    args: input.args,
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.price_update.risk, input.now),
  };
}

/**
 * The §3 block as the builder reads it.
 *
 * `create` is not part of the wire block — at propose time the owner has not
 * ticked anything — but a caller that already knows the tick may pass it, and
 * it wins over `suggested`: the «رسپی» row states what will actually happen.
 */
type MenuItemRecipe = AssistantDraftRecipe & { create?: boolean };

export interface MenuItemActionInput {
  args: Record<string, unknown>;
  categoryName: string;
  /** The resolved block, present only when the proposal carried a recipe. */
  recipe?: MenuItemRecipe;
  now?: Date;
}

export function buildMenuItemAction(
  input: MenuItemActionInput,
): AssistantActionProposal {
  const changes: AssistantActionChange[] = [
    { label: LABEL.name, to: asText(input.args.name) },
    { label: LABEL.price, to: asText(input.args.price) },
    { label: LABEL.category, to: input.categoryName },
  ];
  if (input.recipe) {
    // Last, so the recipe is the last thing the owner reads before deciding.
    const wanted = input.recipe.create ?? input.recipe.suggested;
    changes.push({
      label: LABEL.recipe,
      to: wanted === true ? LABEL.recipeCreated : LABEL.recipeNotCreated,
    });
  }
  return {
    tool: 'menu_item',
    title: LABEL.newItem,
    description: LABEL.newItemBody.replace(
      '{category}',
      () => input.categoryName,
    ),
    changes,
    args: input.args,
    ...(input.recipe ? { recipe: input.recipe } : {}),
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.menu_item.risk, input.now),
  };
}

export interface MenuCreateActionInput {
  args: Record<string, unknown>;
  now?: Date;
}

export function buildMenuCreateAction(
  input: MenuCreateActionInput,
): AssistantActionProposal {
  const changes: AssistantActionChange[] = [
    { label: LABEL.name, to: asText(input.args.name) },
  ];
  if (input.args.theme != null) {
    changes.push({
      label: LABEL.theme,
      to: themeLabelOf(input.args.theme),
    });
  }
  if (input.args.description != null) {
    changes.push({
      label: LABEL.description,
      to: asText(input.args.description),
    });
  }
  if (input.args.defaultLanguage != null) {
    changes.push({
      label: LABEL.language,
      to: asText(input.args.defaultLanguage),
    });
  }
  return {
    tool: 'menu_create',
    title: LABEL.newMenu,
    description: LABEL.newMenuBody,
    changes,
    args: input.args,
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.menu_create.risk, input.now),
  };
}

export interface CategoryCreateActionInput {
  args: Record<string, unknown>;
  /** The stored menu name, when the caller already resolved it. */
  menuName?: string;
  now?: Date;
}

export function buildCategoryCreateAction(
  input: CategoryCreateActionInput,
): AssistantActionProposal {
  const menuName = input.menuName?.trim() || asText(input.args.menuId);
  return {
    tool: 'category_create',
    title: LABEL.newCategory,
    description: LABEL.newCategoryBody.replace('{menu}', () => menuName),
    changes: [
      { label: LABEL.menu, to: menuName },
      { label: LABEL.name, to: asText(input.args.name) },
    ],
    args: input.args,
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.category_create.risk, input.now),
  };
}

export interface ThemeApplyActionInput {
  args: Record<string, unknown>;
  /** The stored menu name, when the caller already resolved it. */
  menuName?: string;
  now?: Date;
}

export function buildThemeApplyAction(
  input: ThemeApplyActionInput,
): AssistantActionProposal {
  const menuName = input.menuName?.trim() || asText(input.args.menuId);
  const theme = themeLabelOf(input.args.theme);
  return {
    tool: 'theme_apply',
    title: LABEL.applyTheme,
    description: LABEL.applyThemeBody
      .replace('{menu}', () => menuName)
      .replace('{theme}', () => theme),
    changes: [
      { label: LABEL.menu, to: menuName },
      { label: LABEL.theme, to: theme },
    ],
    args: input.args,
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.theme_apply.risk, input.now),
  };
}

export interface InventoryCreateActionInput {
  args: Record<string, unknown>;
  now?: Date;
}

export function buildInventoryCreateAction(
  input: InventoryCreateActionInput,
): AssistantActionProposal {
  const changes: AssistantActionChange[] = [
    { label: LABEL.name, to: asText(input.args.name) },
    { label: LABEL.unit, to: asText(input.args.unit) },
  ];
  if (input.args.minStock != null) {
    changes.push({
      label: LABEL.minStock,
      to: asText(input.args.minStock),
    });
  }
  if (input.args.description != null) {
    changes.push({
      label: LABEL.description,
      to: asText(input.args.description),
    });
  }
  return {
    tool: 'inventory_create',
    title: LABEL.newIngredient,
    description: LABEL.newIngredientBody,
    changes,
    args: input.args,
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.inventory_create.risk, input.now),
  };
}

export interface StockInActionInput {
  args: Record<string, unknown>;
  /** The stored item name, when the caller already resolved it. */
  itemName?: string;
  now?: Date;
}

export function buildStockInAction(
  input: StockInActionInput,
): AssistantActionProposal {
  const changes: AssistantActionChange[] = [
    {
      label: LABEL.item,
      to: input.itemName?.trim() || asText(input.args.itemId),
    },
    { label: LABEL.qty, to: asText(input.args.qty) },
    { label: LABEL.unit, to: asText(input.args.unit) },
    { label: LABEL.unitPrice, to: asText(input.args.unitPrice) },
  ];
  if (input.args.batchNumber != null) {
    changes.push({
      label: LABEL.batchNumber,
      to: asText(input.args.batchNumber),
    });
  }
  if (input.args.expiryDate != null) {
    changes.push({
      label: LABEL.expiryDate,
      to: asText(input.args.expiryDate),
    });
  }
  return {
    tool: 'stock_in',
    title: LABEL.stockIn,
    description: LABEL.stockInBody,
    changes,
    args: input.args,
    ...draftMeta(ASSISTANT_TOOL_HANDLERS.stock_in.risk, input.now),
  };
}

export interface StockAdjustActionInput {
  args: Record<string, unknown>;
  /** The stored item name, when the caller already resolved it. */
  itemName?: string;
  now?: Date;
}

export function buildStockAdjustAction(
  input: StockAdjustActionInput,
): AssistantActionProposal {
  const negative = asNumber(input.args.delta) < 0;
  const changes: AssistantActionChange[] = [
    {
      label: LABEL.item,
      to: input.itemName?.trim() || asText(input.args.itemId),
    },
    { label: LABEL.delta, to: asText(input.args.delta) },
    { label: LABEL.unit, to: asText(input.args.unit) },
  ];
  if (input.args.unitCost != null) {
    changes.push({
      label: LABEL.unitCost,
      to: asText(input.args.unitCost),
    });
  }
  if (input.args.notes != null) {
    changes.push({ label: LABEL.notes, to: asText(input.args.notes) });
  }
  return {
    tool: 'stock_adjust',
    title: LABEL.stockAdjust,
    description: LABEL.stockAdjustBody,
    changes,
    args: input.args,
    // A deduction is the sensitive direction: it destroys stock, so it is the
    // one write that also demands the typed confirmation phrase (§3.4). An
    // increase stays at risk 2 even though the registry lists the tool at 3.
    ...draftMeta(negative ? 3 : 2, input.now),
  };
}
