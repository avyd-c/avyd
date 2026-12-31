import { randomUUID } from 'crypto';
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import {
  ASSISTANT_ACTION_TTL_MS,
  ASSISTANT_CONFIRMATION_TEXT,
  canonicalArgsHash,
  canonicalRecipeHash,
  recipeTriples,
  ASSISTANT_READ_TOOLS,
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_TOOL_HANDLERS,
  ASSISTANT_UPSTREAM_TOOLS,
  type AssistantActionProposal,
  buildCategoryCreateAction,
  buildCustomerInsight,
  buildInventoryCreateAction,
  buildInventorySearchReport,
  INVENTORY_SEARCH_ROW_LIMIT,
  buildMenuCreateAction,
  buildMenuEngineeringReport,
  buildMenuItemAction,
  buildPriceAction,
  buildRecipeLookupReport,
  buildSalesReport,
  buildStockAdjustAction,
  buildStockInAction,
  buildStockReport,
  customerInsightInputFromReport,
  marginPercentOf,
  MENU_ENGINEERING_CARD_ROW_LIMIT,
  salesReportInputFromOverview,
  stockReportInputFromOverview,
  buildThemeApplyAction,
  buildThemeSuggestionReport,
  buildUpstreamMessages,
  parseDisabledTools,
  selectToolsForPrompt,
  simpleAction,
  isAssistantTool,
  isExecutableAssistantTool,
  parseToolCall,
  readUpstreamReply,
  validateExecuteArgs,
  validateToolArgs,
} from './assistant-tools';
import {
  ASSISTANT_EXECUTABLE_TOOLS,
  ASSISTANT_TOOLS,
} from '../dto/execute-assistant.dto';
import { AssistantHistoryEntryDto } from '../dto/message-assistant.dto';
import { MENU_THEMES } from '../../menu/menu-themes';
import type { ReportsCustomerInsight } from '../../reports/reports.service';
import type {
  MenuEngineeringReport,
  MenuEngineeringRow,
} from '../../reports/menu-engineering';

/** One published JSON Schema node, however deeply nested. */
type SchemaNode = Record<string, unknown>;

/**
 * The bare i18n key a `BadRequestException` carries.
 *
 * `new BadRequestException('assistant.x')` stores that string in the exception's
 * own `message`; `getResponse()` is the full `{ message, error, statusCode }`
 * envelope the filter later reads.
 */
function keyOf(err: unknown): string {
  return (err as BadRequestException).message;
}

/** The schema the upstream model is handed for one tool. */
function schemaOf(tool: string): SchemaNode {
  const found = ASSISTANT_UPSTREAM_TOOLS.find((t) => t.function.name === tool);
  if (!found) throw new Error(`no such tool: ${tool}`);
  return found.function.parameters as unknown as SchemaNode;
}

/** The `properties` block of one tool's schema. */
function propertiesOf(tool: string): SchemaNode {
  return schemaOf(tool).properties as SchemaNode;
}

/** One argument schema inside a tool. */
function arg(tool: string, key: string): unknown {
  return propertiesOf(tool)[key];
}

/**
 * Every `type: 'object'` node of a published schema, at any depth.
 *
 * The recipe sub-object is nested inline, so "closed at the top level" is not
 * enough: an unclosed nested object is a key the model can invent one level
 * down, where nothing re-checks it.
 */
function objectNodes(node: unknown): SchemaNode[] {
  if (Array.isArray(node)) {
    const entries = node as unknown[];
    return entries.flatMap((entry) => objectNodes(entry));
  }
  if (typeof node !== 'object' || node === null) return [];
  const record = node as SchemaNode;
  const found = record.type === 'object' ? [record] : [];
  for (const value of Object.values(record)) {
    found.push(...objectNodes(value));
  }
  return found;
}

/**
 * Keys present with an `undefined` value, at any depth.
 *
 * A card field the builder forgot to fill renders as an empty tile, so a builder
 * must leave such a key out entirely rather than set it to undefined.
 */
function undefinedKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) {
    const entries = value as unknown[];
    return entries.flatMap((entry, i) => undefinedKeys(entry, `${path}[${i}]`));
  }
  if (typeof value !== 'object' || value === null) return [];
  const found: string[] = [];
  for (const [key, entry] of Object.entries(value as SchemaNode)) {
    if (entry === undefined) found.push(`${path}.${key}`);
    else found.push(...undefinedKeys(entry, `${path}.${key}`));
  }
  return found;
}

/** A well-formed propose payload for `menu_item`, with an optional recipe. */
function proposeArgs(recipe?: SchemaNode): Record<string, unknown> {
  return {
    categoryId: 'c1',
    name: 'لاته',
    price: 60000,
    ...(recipe ? { recipe } : {}),
  };
}

/** A recipe in the execute shape the client echoes back on confirm. */
function executeRecipe(overrides: SchemaNode = {}): SchemaNode {
  return {
    create: true,
    ingredients: [
      { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId: 'i1' },
      { name: 'یخ', qty: 3, unit: 'عدد', createIfMissing: false },
    ],
    ...overrides,
  };
}

/** One slice-A matrix row, with only the fields a test varies spelled out. */
function matrixRow(
  overrides: Partial<MenuEngineeringRow> = {},
): MenuEngineeringRow {
  return {
    menuItemId: randomUUID(),
    name: 'برگر',
    sellingPrice: 100000,
    unitCost: 40000,
    costKnown: true,
    margin: 60000,
    marginPercent: 60,
    unitsSold: 10,
    revenue: 1000000,
    classification: 'star',
    explanation: 'ستاره: هم پرفروش است و هم حاشیه سود خوبی دارد.',
    ...overrides,
  };
}

/** The matrix envelope `ReportsService.getMenuEngineering` returns. */
function matrix(
  overrides: Partial<MenuEngineeringReport> = {},
): MenuEngineeringReport {
  const rows = overrides.rows ?? [matrixRow()];
  return {
    range: { from: '2026-10-01', to: '2026-10-30', days: 30 },
    rows,
    totalRows: rows.length,
    truncated: false,
    medianUnitsSold: 5,
    medianMargin: 30000,
    ...overrides,
  };
}

/** A resolved §3 block: matched ids, stock and price filled in. */
const RESOLVED_INGREDIENT = {
  name: 'شیر',
  qty: 200,
  unit: 'ml',
  matched: true,
  inventoryItemId: 'i1',
  currentStock: 4000,
  baseUnit: 'ml',
  unitPrice: 6500,
};

describe('AssistantTools', () => {
  describe('tool registry', () => {
    it('advertises exactly the DTO tools to the upstream model', () => {
      expect(ASSISTANT_UPSTREAM_TOOLS.map((t) => t.function.name)).toEqual([
        ...ASSISTANT_TOOLS,
      ]);
    });

    it('closes every argument schema at every depth, so a hallucinated key is rejected not ignored', () => {
      for (const tool of ASSISTANT_UPSTREAM_TOOLS) {
        expect(tool.function.parameters.additionalProperties).toBe(false);
        expect(tool.function.description.trim()).not.toBe('');
        for (const node of objectNodes(tool.function.parameters)) {
          expect(node.additionalProperties).toBe(false);
        }
      }
    });

    it('takes no arguments at all for stock_audit', () => {
      expect(schemaOf('stock_audit').properties).toEqual({});
      expect(schemaOf('stock_audit').required).toBeUndefined();
    });

    it('makes percent and direction mandatory for a price_update', () => {
      expect(schemaOf('price_update').required).toEqual([
        'percent',
        'direction',
      ]);
    });

    it('accepts either an id or a name for a recipe_lookup', () => {
      expect(schemaOf('recipe_lookup').required).toBeUndefined();
      expect(Object.keys(propertiesOf('recipe_lookup'))).toEqual([
        'menuItemId',
        'itemName',
      ]);
      expect(validateToolArgs('recipe_lookup', { itemName: 'لاته' })).toEqual({
        itemName: 'لاته',
      });
      expect(() => validateToolArgs('recipe_lookup', {})).toThrow(
        'assistant.invalid_tool_args',
      );
    });

    it('gives menu_engineering only the optional window arguments', () => {
      expect(schemaOf('menu_engineering').required).toBeUndefined();
      expect(Object.keys(propertiesOf('menu_engineering'))).toEqual([
        'days',
        'from',
        'to',
      ]);
      expect(validateToolArgs('menu_engineering', {})).toEqual({});
      expect(
        validateToolArgs('menu_engineering', { days: 7, from: '2026-10-01' }),
      ).toEqual({ days: 7, from: '2026-10-01' });
      // The same window bounds every dated read enforces.
      expect(() => validateToolArgs('menu_engineering', { days: 0 })).toThrow(
        'assistant.invalid_tool_args',
      );
    });

    it('omits required entirely for the tools whose arguments are all optional', () => {
      const optional = [
        'sales_report',
        'customer_insight',
        'inventory_search',
        'theme_suggest',
      ];
      for (const tool of optional) {
        expect(schemaOf(tool).required).toBeUndefined();
        expect(Object.keys(propertiesOf(tool)).length).toBeGreaterThan(0);
      }
    });

    it('publishes the four keys a stock_in cannot do without', () => {
      expect(schemaOf('stock_in').required).toEqual([
        'qty',
        'unit',
        'unitPrice',
      ]);
      expect(
        validateToolArgs('stock_in', {
          itemName: 'برنج',
          qty: 2,
          unit: 'kg',
          unitPrice: 1000,
        }),
      ).toHaveProperty('itemName');
      expect(() =>
        validateToolArgs('stock_in', { qty: 2, unit: 'kg', unitPrice: 1000 }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('publishes delta as a plain signed number, with no floor under it', () => {
      expect(arg('stock_adjust', 'delta')).toEqual({ type: 'number' });
    });

    it('takes the theme enum from the menu module rather than redeclaring it', () => {
      expect(arg('theme_apply', 'theme')).toEqual({
        type: 'string',
        enum: [...MENU_THEMES],
      });
      expect(arg('menu_create', 'theme')).toEqual({
        type: 'string',
        enum: [...MENU_THEMES],
      });
    });

    it('publishes the propose recipe inline, with no $ref to resolve', () => {
      expect(arg('menu_item', 'recipe')).toEqual({
        type: 'object',
        additionalProperties: false,
        required: ['suggested', 'ingredients'],
        properties: {
          suggested: { type: 'boolean' },
          reason: { type: 'string', maxLength: 300 },
          ingredients: {
            type: 'array',
            minItems: 1,
            maxItems: 20,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'qty', 'unit'],
              properties: {
                name: { type: 'string', maxLength: 120 },
                qty: { type: 'number' },
                unit: { type: 'string' },
              },
            },
          },
        },
      });
    });

    it('never shows the model the execute-only keys, at any depth', () => {
      const published = JSON.stringify(schemaOf('menu_item'));
      const forbidden = ['create', 'inventoryItemId', 'createIfMissing'];
      for (const key of forbidden) {
        expect(published).not.toContain(key);
      }
    });

    it('separates the read-only tools from the ones that may be executed', () => {
      for (const tool of ASSISTANT_EXECUTABLE_TOOLS) {
        expect(isExecutableAssistantTool(tool)).toBe(true);
      }
      const reads = ASSISTANT_TOOLS.filter(
        (name) => !isExecutableAssistantTool(name),
      );
      expect(reads).toHaveLength(28);
      expect(ASSISTANT_EXECUTABLE_TOOLS).toHaveLength(30);
      for (const tool of reads) {
        expect(isExecutableAssistantTool(tool)).toBe(false);
      }
      expect(isAssistantTool('nope')).toBe(false);
    });
  });

  describe('ASSISTANT_TOOL_HANDLERS', () => {
    it('has one handler for every published tool', () => {
      expect(Object.keys(ASSISTANT_TOOL_HANDLERS).sort()).toEqual(
        [...ASSISTANT_TOOLS].sort(),
      );
    });

    it('declares exactly 28 reads and 30 writes, each with its risk', () => {
      const reads = ASSISTANT_TOOLS.filter(
        (tool) => ASSISTANT_TOOL_HANDLERS[tool].kind === 'read',
      );
      const writes = ASSISTANT_TOOLS.filter(
        (tool) => ASSISTANT_TOOL_HANDLERS[tool].kind === 'write',
      );
      expect(reads).toHaveLength(28);
      expect(writes).toHaveLength(30);
      expect([...ASSISTANT_READ_TOOLS]).toEqual(reads);
      for (const tool of reads) {
        expect(ASSISTANT_TOOL_HANDLERS[tool].risk).toBe(0);
      }
      for (const tool of writes) {
        expect(ASSISTANT_TOOL_HANDLERS[tool].risk).toBeGreaterThanOrEqual(1);
      }
    });

    it('derives the read list from the registry rather than a second list', () => {
      for (const tool of ASSISTANT_READ_TOOLS) {
        expect(ASSISTANT_TOOL_HANDLERS[tool].kind).toBe('read');
        expect(ASSISTANT_EXECUTABLE_TOOLS).not.toContain(tool);
      }
      expect(ASSISTANT_READ_TOOLS).toHaveLength(28);
    });

    it('reserves risk 3 for the sensitive writes only', () => {
      expect(ASSISTANT_TOOL_HANDLERS.stock_adjust.risk).toBe(3);
      const risk3 = ASSISTANT_TOOLS.filter(
        (tool) =>
          ASSISTANT_TOOL_HANDLERS[tool].kind === 'write' &&
          ASSISTANT_TOOL_HANDLERS[tool].risk === 3,
      );
      expect([...risk3].sort()).toEqual([
        'debt_settle',
        'employee_register_assign',
        'shift_end',
        'stock_adjust',
      ]);
    });
  });

  describe('selectToolsForPrompt (سند §۵ grouping)', () => {
    it('offers the menu group for a price question, not the ordering tools', () => {
      const tools = selectToolsForPrompt('قیمت لاته را ببر بالا');
      expect(tools).toContain('price_update');
      expect(tools).toContain('app_help');
      expect(tools).not.toContain('order_status');
    });

    it('keeps both reads of a combined recipe + inventory question', () => {
      const tools = selectToolsForPrompt('رسپی برگر و انبار را ببین');
      expect(tools).toContain('recipe_lookup');
      expect(tools).toContain('inventory_search');
    });

    it('falls back to the full set when nothing matches', () => {
      const tools = selectToolsForPrompt('...');
      expect(tools).toEqual([...ASSISTANT_TOOLS]);
    });

    it('never offers a disabled tool, and unknown disable names are ignored', () => {
      const disabled = parseDisabledTools('price_update, nope_tool');
      expect(disabled.has('price_update')).toBe(true);
      expect(disabled.has('nope_tool')).toBe(false);
      expect(selectToolsForPrompt('قیمت را عوض کن', disabled)).not.toContain(
        'price_update',
      );
      expect(selectToolsForPrompt('...', disabled)).not.toContain(
        'price_update',
      );
    });
  });

  describe('ASSISTANT_SYSTEM_PROMPT', () => {
    it('names every tool, so no tool is invisible to the model', () => {
      for (const tool of ASSISTANT_TOOLS) {
        expect(ASSISTANT_SYSTEM_PROMPT).toContain(tool);
      }
    });

    it('states that reads answer with real numbers and writes only propose', () => {
      expect(ASSISTANT_SYSTEM_PROMPT).toContain('real numbers');
      expect(ASSISTANT_SYSTEM_PROMPT).toContain('PROPOSE');
    });

    it('tells the model it may propose a recipe but may not decide it', () => {
      expect(ASSISTANT_SYSTEM_PROMPT).toContain('createIfMissing');
      expect(ASSISTANT_SYSTEM_PROMPT).toMatch(/MUST NOT/);
    });

    it('forbids turning a threshold reading into a purchase quantity', () => {
      expect(ASSISTANT_SYSTEM_PROMPT).toContain('low-stock (threshold)');
      expect(ASSISTANT_SYSTEM_PROMPT).toContain('never invent a quantity');
      expect(ASSISTANT_SYSTEM_PROMPT).toContain('رو به اتمام نیست');
    });
  });

  describe('validateToolArgs', () => {
    it('accepts a well-formed price_update and returns the arguments untouched', () => {
      const args = {
        itemIds: ['a', 'b'],
        percent: 15,
        direction: 'increase',
      };
      expect(validateToolArgs('price_update', args)).toBe(args);
    });

    it('rejects a price_update that would reprice the whole menu', () => {
      expect(() =>
        validateToolArgs('price_update', {
          percent: 10,
          direction: 'increase',
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects an argument key the tool never declared', () => {
      expect(() =>
        validateToolArgs('price_update', {
          categoryId: 'c',
          percent: 10,
          direction: 'increase',
          hackEverything: true,
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects a missing required argument', () => {
      expect(() =>
        validateToolArgs('menu_item', { categoryId: 'c', price: 1 }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects a percent outside 1..90 and a fractional one', () => {
      for (const percent of [0, 91, 12.5, -10]) {
        expect(() =>
          validateToolArgs('price_update', {
            categoryId: 'c',
            percent,
            direction: 'increase',
          }),
        ).toThrow('assistant.invalid_tool_args');
      }
    });

    it('rejects a direction outside the enum', () => {
      expect(() =>
        validateToolArgs('price_update', {
          categoryId: 'c',
          percent: 10,
          direction: 'sideways',
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects a price_update naming more than fifty items', () => {
      expect(() =>
        validateToolArgs('price_update', {
          itemIds: Array.from({ length: 51 }, (_, i) => `i${i}`),
          percent: 10,
          direction: 'decrease',
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects a menu_item with an over-long name or a negative price', () => {
      expect(() =>
        validateToolArgs('menu_item', {
          categoryId: 'c',
          name: 'x'.repeat(81),
          price: 1000,
        }),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateToolArgs('menu_item', {
          categoryId: 'c',
          name: 'لاته',
          price: -1,
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects arguments that are not a plain object', () => {
      for (const args of [[], 'percent', 7, null, undefined]) {
        expect(() => validateToolArgs('stock_audit', args)).toThrow(
          'assistant.invalid_tool_args',
        );
      }
    });

    it('rejects a days window outside 1..365 rather than clamping it', () => {
      expect(() => validateToolArgs('sales_report', { days: 0 })).toThrow(
        'assistant.invalid_tool_args',
      );
      expect(() => validateToolArgs('sales_report', { days: 366 })).toThrow(
        'assistant.invalid_tool_args',
      );
      expect(validateToolArgs('sales_report', { days: 30 })).toEqual({
        days: 30,
      });
    });

    it('advertises and accepts ISO from/to dates on the two windowed reports', () => {
      for (const tool of ['sales_report', 'customer_insight'] as const) {
        for (const key of ['from', 'to']) {
          expect(arg(tool, key)).toEqual({ type: 'string', maxLength: 64 });
        }
        const description = ASSISTANT_UPSTREAM_TOOLS.find(
          (entry) => entry.function.name === tool,
        )!.function.description;
        expect(description).toContain('from');
        expect(description).toContain('to');
        expect(description).toContain('ISO');
        const args = { from: '2026-01-10', to: '2026-01-16' };
        expect(validateToolArgs(tool, args)).toBe(args);
        expect(() => validateToolArgs(tool, { from: 'x'.repeat(65) })).toThrow(
          'assistant.invalid_tool_args',
        );
        expect(() => validateToolArgs(tool, { from: 20260110 })).toThrow(
          'assistant.invalid_tool_args',
        );
      }
    });

    it('keeps stock_audit zero-arg and rejects invented window keys', () => {
      expect(arg('stock_audit', 'from')).toBeUndefined();
      expect(() =>
        validateToolArgs('stock_audit', { from: '2026-01-10' }),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateToolArgs('sales_report', { from: '2026-01-10', nope: 1 }),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateToolArgs('customer_insight', { to: '2026-01-16', nope: 1 }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects a theme outside the menu module list', () => {
      expect(() =>
        validateToolArgs('theme_apply', { menuId: 'm1', theme: 'neon' }),
      ).toThrow('assistant.invalid_tool_args');
      const garden = { menuId: 'm1', theme: 'garden' };
      expect(validateToolArgs('theme_apply', garden)).toBe(garden);
    });

    it('rejects a menu name shorter than the two characters it publishes', () => {
      expect(() => validateToolArgs('menu_create', { name: 'a' })).toThrow(
        'assistant.invalid_tool_args',
      );
      expect(validateToolArgs('menu_create', { name: 'کافه' })).toEqual({
        name: 'کافه',
      });
    });

    it('accepts a menu_item carrying a propose-shaped recipe', () => {
      const args = proposeArgs({
        suggested: true,
        reason: 'چون آیتم‌های شیرین فروش خوبی دارند.',
        ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
      });
      expect(validateToolArgs('menu_item', args)).toBe(args);
    });

    it('refuses `create` on the model path, so a model cannot execute its own proposal', () => {
      const args = proposeArgs(executeRecipe());
      expect(() => validateToolArgs('menu_item', args)).toThrow(
        'assistant.invalid_tool_args',
      );
    });

    it('refuses the resolve-only keys on the model path', () => {
      expect(() =>
        validateToolArgs('menu_item', {
          categoryId: 'c1',
          name: 'لاته',
          price: 1,
          inventoryItemId: 'i1',
        }),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateToolArgs('menu_item', {
          categoryId: 'c1',
          name: 'لاته',
          price: 1,
          recipe: {
            suggested: true,
            ingredients: [
              { name: 'شیر', qty: 1, unit: 'ml', createIfMissing: true },
            ],
          },
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('refuses a recipe missing the keys the propose shape requires', () => {
      expect(() =>
        validateToolArgs('menu_item', proposeArgs({ ingredients: [] })),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateToolArgs(
          'menu_item',
          proposeArgs({
            suggested: true,
            ingredients: [{ name: 'شیر', qty: 1 }],
          }),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('refuses an empty recipe list and one past the ingredient bound', () => {
      expect(() =>
        validateToolArgs(
          'menu_item',
          proposeArgs({ suggested: true, ingredients: [] }),
        ),
      ).toThrow('assistant.invalid_tool_args');
      const tooMany = Array.from({ length: 21 }, (_, i) => ({
        name: `ماده ${i}`,
        qty: 1,
        unit: 'g',
      }));
      expect(() =>
        validateToolArgs(
          'menu_item',
          proposeArgs({ suggested: true, ingredients: tooMany }),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('refuses a reason or an ingredient name past its published length', () => {
      const ingredient = { name: 'شیر', qty: 1, unit: 'g' };
      expect(() =>
        validateToolArgs(
          'menu_item',
          proposeArgs({
            suggested: true,
            reason: 'ر'.repeat(301),
            ingredients: [ingredient],
          }),
        ),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateToolArgs(
          'menu_item',
          proposeArgs({
            suggested: true,
            ingredients: [{ ...ingredient, name: 'م'.repeat(121) }],
          }),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });
  });

  describe('validateExecuteArgs', () => {
    it('accepts the execute recipe shape and returns the caller own object', () => {
      const args = proposeArgs(executeRecipe());
      expect(validateExecuteArgs('menu_item', args)).toBe(args);
    });

    it('rejects the propose shape, whose absence of create is the bug', () => {
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs({
            suggested: true,
            reason: 'پیشنهاد دستیار',
            ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
          }),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects a recipe missing create or ingredients', () => {
      const broken: SchemaNode[] = [
        {
          ingredients: [
            { name: 'شیر', qty: 1, unit: 'ml', createIfMissing: true },
          ],
        },
        { create: true },
      ];
      for (const recipe of broken) {
        const args = proposeArgs(recipe);
        expect(() => validateExecuteArgs('menu_item', args)).toThrow(
          'assistant.invalid_tool_args',
        );
      }
    });

    it('rejects a create that is not a boolean', () => {
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(executeRecipe({ create: 'true' })),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects an empty ingredient list and one past the bound', () => {
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(executeRecipe({ ingredients: [] })),
        ),
      ).toThrow('assistant.invalid_tool_args');
      const tooMany = Array.from({ length: 21 }, (_, i) => ({
        name: `ماده ${i}`,
        qty: 1,
        unit: 'g',
        inventoryItemId: `i${i}`,
      }));
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(executeRecipe({ ingredients: tooMany })),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects an ingredient missing name, qty or unit', () => {
      const broken: SchemaNode[] = [
        { qty: 1, unit: 'ml', createIfMissing: false },
        { name: 'شیر', unit: 'ml', createIfMissing: false },
        { name: 'شیر', qty: 1, createIfMissing: false },
      ];
      for (const entry of broken) {
        expect(() =>
          validateExecuteArgs(
            'menu_item',
            proposeArgs(executeRecipe({ ingredients: [entry] })),
          ),
        ).toThrow('assistant.invalid_tool_args');
      }
    });

    it('rejects an inventoryItemId that arrives with createIfMissing', () => {
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(
            executeRecipe({
              ingredients: [
                {
                  name: 'شیر',
                  qty: 1,
                  unit: 'ml',
                  inventoryItemId: 'i1',
                  createIfMissing: true,
                },
              ],
            }),
          ),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects an unresolved ingredient with no createIfMissing answer', () => {
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(
            executeRecipe({
              ingredients: [{ name: 'شیر', qty: 1, unit: 'ml' }],
            }),
          ),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('rejects an unknown key at any depth', () => {
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(executeRecipe({ alsoCreate: true })),
        ),
      ).toThrow('assistant.invalid_tool_args');
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(
            executeRecipe({
              ingredients: [
                {
                  name: 'شیر',
                  qty: 1,
                  unit: 'ml',
                  inventoryItemId: 'i1',
                  note: 'x',
                },
              ],
            }),
          ),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('accepts a recipe the owner chose not to create, but still checks the list', () => {
      const declined = proposeArgs(executeRecipe({ create: false }));
      expect(validateExecuteArgs('menu_item', declined)).toBe(declined);
      expect(() =>
        validateExecuteArgs(
          'menu_item',
          proposeArgs(
            executeRecipe({
              create: false,
              ingredients: [{ name: 'شیر', qty: 1, unit: 'ml' }],
            }),
          ),
        ),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('still demands the menu_item keys around the recipe', () => {
      expect(() =>
        validateExecuteArgs('menu_item', { recipe: executeRecipe() }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('delegates every other tool to validateToolArgs unchanged', () => {
      const good = { categoryId: 'c1', percent: 10, direction: 'increase' };
      expect(validateExecuteArgs('price_update', good)).toBe(
        validateToolArgs('price_update', good),
      );
      const noTarget = { percent: 10 };
      expect(() => validateExecuteArgs('price_update', noTarget)).toThrow(
        'assistant.invalid_tool_args',
      );
      expect(() => validateExecuteArgs('stock_audit', { nope: 1 })).toThrow(
        'assistant.invalid_tool_args',
      );
      for (const tool of ASSISTANT_TOOLS) {
        expect(() => validateExecuteArgs(tool, null)).toThrow(
          'assistant.invalid_tool_args',
        );
      }
    });
  });

  describe('parseToolCall', () => {
    it('reads a well-formed OpenAI tool call', () => {
      expect(
        parseToolCall({
          id: 'call_1',
          function: { name: 'sales_report', arguments: '{"days":7}' },
        }),
      ).toEqual({ tool: 'sales_report', args: { days: 7 } });
    });

    it('accepts an already-parsed arguments object as well as the JSON string', () => {
      expect(
        parseToolCall({ function: { name: 'stock_audit', arguments: {} } }),
      ).toEqual({ tool: 'stock_audit', args: {} });
    });

    it('refuses a tool the registry does not publish', () => {
      expect(() =>
        parseToolCall({ function: { name: 'drop_database', arguments: '{}' } }),
      ).toThrow('assistant.invalid_tool');
    });

    it('refuses arguments that are not valid JSON', () => {
      expect(() =>
        parseToolCall({
          function: { name: 'sales_report', arguments: '{days:' },
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('refuses arguments whose JSON is not an object', () => {
      expect(() =>
        parseToolCall({
          function: { name: 'sales_report', arguments: '[1,2]' },
        }),
      ).toThrow('assistant.invalid_tool_args');
    });

    it('refuses a call with no name at all', () => {
      expect(() => parseToolCall({ function: {} })).toThrow(
        'assistant.invalid_tool',
      );
    });
  });

  describe('buildUpstreamMessages', () => {
    it('maps the wire turn shape onto OpenAI content, oldest first', () => {
      const history: AssistantHistoryEntryDto[] = [
        { role: 'user', text: 'سلام' },
        { role: 'assistant', text: 'سلام!' },
      ];
      expect(buildUpstreamMessages(history)).toEqual([
        { role: 'user', content: 'سلام' },
        { role: 'assistant', content: 'سلام!' },
      ]);
    });

    it('drops the oldest turns once the cap is exceeded, keeping the tail', () => {
      const history: AssistantHistoryEntryDto[] = Array.from(
        { length: 30 },
        (_, i) => ({ role: 'user' as const, text: `t${i}` }),
      );
      const kept = buildUpstreamMessages(history);
      expect(kept).toHaveLength(20);
      expect(kept[0]).toEqual({ role: 'user', content: 't10' });
      expect(kept[19]).toEqual({ role: 'user', content: 't29' });
    });

    it('reads a null history as no history instead of iterating it', () => {
      expect(buildUpstreamMessages(null)).toEqual([]);
    });
  });

  describe('readUpstreamReply', () => {
    it('reads the prose, the model id and the token usage', () => {
      expect(
        readUpstreamReply({
          model: 'gapgpt-agent',
          choices: [{ message: { role: 'assistant', content: 'سلام' } }],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 4,
            total_tokens: 14,
          },
        }),
      ).toEqual({
        text: 'سلام',
        model: 'gapgpt-agent',
        usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14 },
      });
    });

    it('normalises the first tool call of a turn', () => {
      const reply = readUpstreamReply({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  function: {
                    name: 'price_update',
                    arguments:
                      '{"categoryId":"c","percent":10,"direction":"increase"}',
                  },
                },
                { function: { name: 'stock_audit', arguments: '{}' } },
              ],
            },
          },
        ],
      });
      expect(reply.toolCall).toEqual({
        name: 'price_update',
        rawArgs: '{"categoryId":"c","percent":10,"direction":"increase"}',
      });
    });

    it('exposes every tool call of a turn, with the provider ids', () => {
      const reply = readUpstreamReply({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: 'c1',
                  function: { name: 'sales_report', arguments: '{}' },
                },
                {
                  id: 'c2',
                  function: { name: 'stock_audit', arguments: '{}' },
                },
              ],
            },
          },
        ],
      });

      expect(reply.toolCalls).toEqual([
        { id: 'c1', name: 'sales_report', rawArgs: '{}' },
        { id: 'c2', name: 'stock_audit', rawArgs: '{}' },
      ]);
      // The single-call field stays the first entry, so old callers do not
      // have to learn about the array.
      expect(reply.toolCall).toEqual(reply.toolCalls?.[0]);
    });

    it('omits the usage block when the upstream did not send one', () => {
      const reply = readUpstreamReply({
        choices: [{ message: { content: 'hi' } }],
      });
      expect(reply.usage).toBeUndefined();
      expect(reply.model).toBeUndefined();
    });

    it('maps a broken upstream answer to assistant.ai_upstream_error', () => {
      for (const body of [
        null,
        'nope',
        {},
        { choices: [] },
        { choices: [{}] },
        { choices: [{ message: 'hi' }] },
      ]) {
        expect(() => readUpstreamReply(body)).toThrow(BadGatewayException);
        try {
          readUpstreamReply(body);
        } catch (err) {
          expect((err as BadGatewayException).message).toBe(
            'assistant.ai_upstream_error',
          );
        }
      }
    });
  });

  describe('buildSalesReport', () => {
    const now = new Date('2026-10-16T12:00:00.000Z');

    it('reports revenue, order count and average order value for the window', () => {
      const report = buildSalesReport({
        days: 7,
        now,
        revenue: 4500000,
        orders: 30,
        previousRevenue: 3000000,
        previousOrders: 25,
        topItems: [
          { label: 'برگر', value: 2000000 },
          { label: 'لاته', value: 1000000 },
        ],
        windowComplete: true,
      });

      expect(report.metrics.map((m) => m.label)).toHaveLength(3);
      const revenue = report.metrics[0];
      expect(revenue.value).toBe('4,500,000');
      expect(revenue.delta).toBe('+50%');
      expect(revenue.tone).toBe('up');
      expect(report.metrics[1].delta).toBe('+20%');
      expect(report.metrics[2].value).toBe('150,000');
    });

    it('scales every row bar against the largest row of the same list', () => {
      const report = buildSalesReport({
        days: 7,
        now,
        revenue: 3000000,
        orders: 30,
        previousRevenue: null,
        previousOrders: null,
        topItems: [
          { label: 'برگر', value: 3000000 },
          { label: 'لاته', value: 1500000 },
        ],
        windowComplete: false,
      });
      expect(report.rows?.map((r) => r.share)).toEqual([100, 50]);
      for (const row of report.rows ?? []) {
        expect(Number.isInteger(row.share)).toBe(true);
        expect(row.share).toBeGreaterThanOrEqual(0);
        expect(row.share).toBeLessThanOrEqual(100);
      }
    });

    it('withholds the delta and says why when the previous window was not fully read', () => {
      const report = buildSalesReport({
        days: 7,
        now,
        revenue: 1000,
        orders: 1,
        previousRevenue: null,
        previousOrders: null,
        topItems: [],
        windowComplete: false,
      });
      expect(report.metrics.every((m) => m.delta === undefined)).toBe(true);
      expect(report.footer?.trim()).not.toBe('');
    });

    it('reports a window with no orders as zeros rather than NaN', () => {
      const report = buildSalesReport({
        days: 7,
        now,
        revenue: 0,
        orders: 0,
        previousRevenue: 0,
        previousOrders: 0,
        topItems: [],
        windowComplete: true,
      });
      for (const metric of report.metrics) {
        expect(metric.value).not.toContain('NaN');
      }
      expect(report.rows).toBeUndefined();
    });

    it('marks a window the reports clamp shortened, and never claims the whole period', () => {
      const report = buildSalesReport({
        days: 30,
        requestedDays: 90,
        now,
        revenue: 1000,
        orders: 1,
        previousRevenue: null,
        previousOrders: null,
        topItems: [],
        windowComplete: false,
      });
      expect(report.truncated).toBe(true);
      expect(report.totalRows).toBe(90);
      // The label names the 30 covered days, not the 90 the model asked for.
      expect(report.period).toBe('2026-09-17 تا 2026-10-16');
      expect(report.footer).toContain('30');
      expect(report.footer).toContain('90');
    });

    it('names the exact window it covered', () => {
      const report = buildSalesReport({
        days: 7,
        now,
        revenue: 0,
        orders: 0,
        previousRevenue: 0,
        previousOrders: 0,
        topItems: [],
        windowComplete: true,
      });
      // Seven LOCAL dates, not eight and not a UTC-shifted 7×24h label.
      expect(report.period).toBe('2026-10-10 تا 2026-10-16');
      expect(report.period).not.toContain('2026-10-09');
    });
  });

  describe('buildStockReport', () => {
    it('lists the items running out, with bars relative to the largest', () => {
      const report = buildStockReport({
        lowStock: [
          { label: 'برنج', value: '1 kg', qty: 1 },
          { label: 'گوشت', value: '0.5 kg', qty: 0.5 },
        ],
        expiring: 2,
        totalValue: 12500000,
        itemCount: 18,
      });
      expect(report.metrics.map((m) => m.value)).toEqual([
        '12,500,000',
        '2',
        '18',
      ]);
      expect(report.rows?.map((r) => r.share)).toEqual([100, 50]);
    });

    it('leaves the row list out when nothing is running out', () => {
      const report = buildStockReport({
        lowStock: [],
        expiring: 0,
        totalValue: 0,
        itemCount: 0,
      });
      expect(report.rows).toBeUndefined();
    });

    it('never turns an empty low-stock list into a do-not-order answer', () => {
      const report = buildStockReport({
        lowStock: [],
        expiring: 2,
        totalValue: 0,
        itemCount: 5,
      });
      expect(report.footer).toContain('هیچ ماده اولیه‌ای رو به اتمام نیست');
      expect(report.footer).toContain('برای آخر هفته چه مقدار لازم دارید');
      expect(report.footer).toContain('2 مورد');
    });
  });

  describe('buildInventorySearchReport', () => {
    it('lists what was found, with the base unit on every row', () => {
      const report = buildInventorySearchReport({
        items: [
          { label: 'برنج', qty: 2000, baseUnit: 'g', low: false },
          { label: 'روغن', qty: 500, baseUnit: 'ml', low: true },
        ],
      });
      expect(report.rows).toEqual([
        { label: 'برنج', value: '2000 g', share: 100 },
        { label: 'روغن', value: '500 ml', share: 25 },
      ]);
      expect(report.metrics.map((m) => m.value)).toEqual(['2', '1']);
      expect(report.footer).toContain('2');
      expect(report.footer).toContain('1');
      expect(undefinedKeys(report)).toEqual([]);
    });

    it('caps the printed rows while the counts still describe the whole read', () => {
      const items = Array.from({ length: 200 }, (_, index) => ({
        label: `ماده ${index}`,
        qty: index + 1,
        baseUnit: 'g',
        low: index < 30,
      }));

      const report = buildInventorySearchReport({
        items,
        itemCount: 5000,
        lowCount: 321,
        truncated: true,
        totalRows: 5000,
      });

      // The stored card is bounded, but the numbers on it are the whole read.
      expect(report.rows).toHaveLength(INVENTORY_SEARCH_ROW_LIMIT);
      expect(report.metrics.map((metric) => metric.value)).toEqual([
        '5,000',
        '321',
      ]);
      expect(report.truncated).toBe(true);
      // The footer prints raw counts (no thousands separator) ...
      expect(report.footer).toContain('5000 قلم');
      expect(report.footer).toContain('321 مورد');
      // ...and says which slice of them the capped card stored.
      expect(report.footer).toContain(
        `${INVENTORY_SEARCH_ROW_LIMIT} ردیف از 5000`,
      );
    });

    it('says how many rows were missed when the pantry read was truncated', () => {
      const report = buildInventorySearchReport({
        items: [{ label: 'برنج', qty: 2, baseUnit: 'kg', low: false }],
        truncated: true,
        totalRows: 5000,
      });
      expect(report.truncated).toBe(true);
      expect(report.totalRows).toBe(5000);
      expect(report.footer).toContain('5000');
      expect(report.footer).toContain('1');
    });

    it('leaves the row list out for an empty pantry rather than printing empty bars', () => {
      const report = buildInventorySearchReport({ items: [] });
      expect(report.rows).toBeUndefined();
      expect(report.footer?.trim()).not.toBe('');
      expect(report.metrics.every((m) => m.value === '0')).toBe(true);
    });
  });

  describe('buildCustomerInsight', () => {
    it('counts active and returning customers and what each brought in', () => {
      const report = buildCustomerInsight({
        days: 30,
        now: new Date('2026-10-16T12:00:00.000Z'),
        activeCustomers: 12,
        returningCustomers: 5,
        revenue: 6000000,
        previousActiveCustomers: 10,
        topCustomers: [{ label: 'علی', value: 1200000 }],
        windowComplete: true,
      });
      expect(report.metrics.map((m) => m.value)).toEqual([
        '12',
        '5',
        '500,000',
      ]);
      expect(report.metrics[0].delta).toBe('+20%');
      expect(report.rows?.[0]).toEqual({
        label: 'علی',
        value: '1,200,000',
        share: 100,
      });
    });

    it('never divides by zero when the window had no revenue', () => {
      const report = buildCustomerInsight({
        days: 30,
        now: new Date('2026-10-16T12:00:00.000Z'),
        activeCustomers: 0,
        returningCustomers: 0,
        revenue: 0,
        previousActiveCustomers: null,
        topCustomers: [],
        windowComplete: true,
      });
      for (const metric of report.metrics) {
        expect(metric.value).not.toContain('NaN');
      }
    });
  });

  describe('buildRecipeLookupReport', () => {
    it('counts the ingredients, totals the cost and lists every line', () => {
      const report = buildRecipeLookupReport({
        itemName: 'لاته',
        hasRecipe: true,
        ingredients: [
          { label: 'شیر', qty: 200, unit: 'ml', cost: 120000 },
          { label: 'یخ', qty: 3, unit: 'عدد', cost: 30000 },
        ],
        totalCost: 150000,
      });
      const values = report.metrics.map((m) => m.value);
      expect(values).toEqual(['دارد', '2', '150,000']);
      expect(report.rows).toEqual([
        { label: 'شیر', value: '200 ml', share: 100 },
        { label: 'یخ', value: '3 عدد', share: 25 },
      ]);
      expect(report.footer).toContain('لاته');
      expect(undefinedKeys(report)).toEqual([]);
    });

    it('says an item has no recipe instead of printing an empty ingredient list', () => {
      const report = buildRecipeLookupReport({
        itemName: 'لاته',
        hasRecipe: false,
        ingredients: [],
        totalCost: 0,
      });
      expect(report.metrics[0].value).toBe('ندارد');
      expect(report.rows).toBeUndefined();
      expect(report.metrics[2].value).toBe('0');
    });
  });

  describe('buildThemeSuggestionReport', () => {
    it('gives every theme a metric and marks the recommended one', () => {
      const report = buildThemeSuggestionReport({ recommended: 'midnight' });
      const labels = report.metrics.map((m) => m.label);
      expect(labels).toEqual([
        'کلاسیک',
        'نیمه‌شب',
        'باغ',
        'اقیانوس',
        'شکوفه',
        'غروب',
      ]);
      for (const metric of report.metrics) {
        expect(metric.value.trim()).not.toBe('');
      }
      expect(report.metrics[1].delta).toBe('پیشنهاد');
      expect(report.metrics[1].tone).toBe('up');
      expect(report.metrics[0].delta).toBeUndefined();
      expect(report.footer).toContain('نیمه‌شب');
      expect(undefinedKeys(report)).toEqual([]);
    });

    it('prefers the rationale the caller supplied over its own line', () => {
      const report = buildThemeSuggestionReport({
        recommended: 'garden',
        rationales: { garden: 'سبز و تازه، مناسب منوی گیاهی' },
      });
      expect(report.metrics[2].value).toBe('سبز و تازه، مناسب منوی گیاهی');
    });
  });

  describe('buildMenuEngineeringReport', () => {
    const now = new Date('2026-10-16T12:00:00.000Z');

    it('writes each class, price, cost, margin and unit count as text', () => {
      const report = buildMenuEngineeringReport({
        matrix: matrix({
          rows: [
            matrixRow({
              name: 'برگر',
              classification: 'star',
              sellingPrice: 100000,
              unitCost: 40000,
              marginPercent: 60,
              unitsSold: 10,
            }),
            matrixRow({
              name: 'چای',
              classification: 'dog',
              costKnown: false,
              unitCost: 0,
              sellingPrice: 20000,
              marginPercent: 100,
              unitsSold: 1,
            }),
            matrixRow({ name: 'پیتزا', classification: 'plowhorse' }),
            matrixRow({ name: 'سالاد', classification: 'puzzle' }),
          ],
        }),
        now,
      });

      expect(report.title).toBe('مهندسی منو');
      expect(report.period).toBe('2026-10-01 تا 2026-10-30');
      // The first row is the text alternative of the chart: class, price,
      // cost, margin and units, all in the owner's language.
      expect(report.rows?.[0].label).toBe('برگر');
      expect(report.rows?.[0].value).toContain('ستاره');
      expect(report.rows?.[0].value).toContain('100,000');
      expect(report.rows?.[0].value).toContain('40,000');
      expect(report.rows?.[0].value).toContain('60%');
      expect(report.rows?.[0].value).toContain('10 فروش');
      // No recipe: the cost is said to be unknown, never printed as zero.
      expect(report.rows?.[1].value).toContain('نامشخص');
      expect(report.rows?.[1].value).toContain('سگ');
      // All four classes have their owner-facing label, not just the two ends.
      expect(report.rows?.map((row) => row.value.split(' · ')[0])).toEqual([
        'ستاره',
        'سگ',
        'اسب کار',
        'معما',
      ]);
      // The median margin is Toman while a row margin is a percent: the unit
      // is printed rather than leaving a bare number.
      expect(report.footer).toContain('میانه حاشیه سود 30,000 تومان');
      expect(report.generatedAt).toBe(now.toISOString());
      expect(undefinedKeys(report)).toEqual([]);
    });

    it('caps the card rows and says how many were left out', () => {
      const rows = Array.from(
        { length: MENU_ENGINEERING_CARD_ROW_LIMIT + 5 },
        (_, index) => matrixRow({ name: `آیتم ${index}`, unitsSold: index }),
      );

      const report = buildMenuEngineeringReport({
        matrix: matrix({ rows, totalRows: rows.length }),
      });

      expect(report.rows).toHaveLength(MENU_ENGINEERING_CARD_ROW_LIMIT);
      expect(report.truncated).toBe(true);
      expect(report.totalRows).toBe(MENU_ENGINEERING_CARD_ROW_LIMIT + 5);
      const shown = MENU_ENGINEERING_CARD_ROW_LIMIT;
      const all = shown + 5;
      expect(report.footer).toContain(
        `فقط ${shown} ردیف از ${all} نمایش داده شد.`,
      );
    });

    it('discloses a window the reports clamp shortened', () => {
      const report = buildMenuEngineeringReport({
        matrix: matrix({
          range: { from: '2026-09-17', to: '2026-10-16', days: 30 },
        }),
        requestedDays: 90,
      });

      // 90 days were asked for, 30 were covered: the card says both instead of
      // presenting the clamp as the requested period.
      expect(report.truncated).toBe(true);
      expect(report.totalRows).toBe(90);
      expect(report.footer).toContain('فقط 30 روز از 90 روز نمایش داده شد.');
    });

    it('leaves truncated unset when the whole matrix fits', () => {
      const report = buildMenuEngineeringReport({ matrix: matrix() });

      expect(report.truncated).toBeUndefined();
      expect(report.totalRows).toBeUndefined();
      expect(report.rows).toHaveLength(1);
    });
  });

  describe('buildPriceAction', () => {
    it('echoes the validated arguments and lists every item from its stored price', () => {
      const args = { categoryId: 'c1', percent: 15, direction: 'increase' };
      const action = buildPriceAction({
        args,
        rows: [
          { label: 'برگر', from: 100000, to: 115000 },
          { label: 'لاته', from: 60000, to: 69000 },
        ],
      });
      // The confirmation echoes `args` verbatim — nothing is added, nothing is
      // renamed, so the object the owner approved is the object that runs.
      expect(action.args).toBe(args);
      expect(action.tool).toBe('price_update');
      expect(action.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '115,000' },
        { label: 'لاته', from: '60,000', to: '69,000' },
      ]);
    });

    it('never reads a price out of the arguments it was handed', () => {
      const action = buildPriceAction({
        args: { itemIds: ['i1'], percent: 10, direction: 'increase', price: 1 },
        rows: [{ label: 'برگر', from: 100000, to: 110000 }],
      });
      expect(action.changes[0].from).toBe('100,000');
    });

    it('shows the margin impact of the proposed price from the slice-A cost', () => {
      const action = buildPriceAction({
        args: { itemIds: ['i1'], percent: 15, direction: 'increase' },
        rows: [{ label: 'برگر', from: 100000, to: 115000, unitCost: 40000 }],
      });

      expect(action.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '115,000' },
        // 60,000 / 100,000 = 60%; 75,000 / 115,000 = 65.2%.
        { label: 'حاشیه سود برگر', from: '60%', to: '65.2%' },
      ]);
    });

    it('omits the margin row when the cost was not previewed', () => {
      const action = buildPriceAction({
        args: { itemIds: ['i1'], percent: 10, direction: 'increase' },
        rows: [{ label: 'برگر', from: 100000, to: 110000 }],
      });

      expect(action.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '110,000' },
      ]);
    });

    it('rounds the margin percent to one decimal and floors a free item at zero', () => {
      expect(marginPercentOf(115000, 40000)).toBe(65.2);
      expect(marginPercentOf(0, 40000)).toBe(0);
    });
  });

  describe('buildMenuItemAction', () => {
    it('describes the item that would be added, with no previous value', () => {
      const args = { categoryId: 'c1', name: 'لاته', price: 60000 };
      const action = buildMenuItemAction({
        args,
        categoryName: 'نوشیدنی‌ها',
      });
      expect(action.tool).toBe('menu_item');
      expect(action.args).toBe(args);
      expect(action.changes.map((c) => c.from)).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
      expect(action.changes.map((c) => c.to)).toContain('60000');
      expect(action.description).toContain('نوشیدنی‌ها');
      expect(action.recipe).toBeUndefined();
    });

    it('carries the resolved recipe and puts its row last on the card', () => {
      const args = proposeArgs({
        suggested: true,
        ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
      });
      const recipe = {
        suggested: true,
        reason: 'چون فروش نوشیدنی بالاست.',
        ingredients: [RESOLVED_INGREDIENT],
      };
      const action = buildMenuItemAction({
        args,
        categoryName: 'نوشیدنی‌ها',
        recipe,
      });
      expect(action.recipe).toBe(recipe);
      expect(action.changes[action.changes.length - 1]).toEqual({
        label: 'رسپی',
        to: 'ایجاد می‌شود',
      });
      expect(action.args).toBe(args);
      expect(undefinedKeys(action)).toEqual([]);
    });

    it('says the recipe will not be created when the owner ticked nothing', () => {
      const args = proposeArgs({ suggested: false, ingredients: [] });
      const declined = buildMenuItemAction({
        args,
        categoryName: 'نوشیدنی‌ها',
        recipe: { suggested: false, reason: '', ingredients: [] },
      });
      expect(declined.changes[declined.changes.length - 1].to).toBe(
        'ایجاد نمی‌شود',
      );
      const created = buildMenuItemAction({
        args,
        categoryName: 'نوشیدنی‌ها',
        recipe: {
          suggested: false,
          reason: '',
          ingredients: [],
          create: true,
        },
      });
      expect(created.changes[created.changes.length - 1].to).toBe(
        'ایجاد می‌شود',
      );
    });

    it('adds no recipe row at all when the proposal carried no recipe', () => {
      const action = buildMenuItemAction({
        args: { categoryId: 'c1', name: 'لاته', price: 60000 },
        categoryName: 'نوشیدنی‌ها',
      });
      expect(action.changes).toHaveLength(3);
      expect(action.changes.map((c) => c.label)).not.toContain('رسپی');
    });
  });

  describe('proposal builders', () => {
    const now = new Date('2026-12-08T10:00:00.000Z');
    const expiresAt = new Date(
      now.getTime() + ASSISTANT_ACTION_TTL_MS,
    ).toISOString();

    function proposalCases(): {
      tool: string;
      args: Record<string, unknown>;
      build: () => AssistantActionProposal;
    }[] {
      const priceArgs = {
        itemIds: ['i1'],
        percent: 10,
        direction: 'increase',
      };
      const menuItemArgs = { categoryId: 'c1', name: 'لاته', price: 60000 };
      const menuArgs = { name: 'منوی صبحانه', theme: 'garden' };
      const categoryArgs = { menuId: 'm1', name: 'نوشیدنی‌ها' };
      const themeArgs = { menuId: 'm1', theme: 'midnight' };
      const inventoryArgs = { name: 'برنج', unit: 'kg', minStock: 2 };
      const stockInArgs = {
        itemId: 'i1',
        qty: 5,
        unit: 'kg',
        unitPrice: 120000,
      };
      const adjustArgs = { itemId: 'i1', delta: 3, unit: 'kg' };
      return [
        {
          tool: 'price_update',
          args: priceArgs,
          build: () =>
            buildPriceAction({
              args: priceArgs,
              rows: [{ label: 'برگر', from: 100000, to: 110000 }],
              now,
            }),
        },
        {
          tool: 'menu_item',
          args: menuItemArgs,
          build: () =>
            buildMenuItemAction({
              args: menuItemArgs,
              categoryName: 'نوشیدنی‌ها',
              now,
            }),
        },
        {
          tool: 'menu_create',
          args: menuArgs,
          build: () => buildMenuCreateAction({ args: menuArgs, now }),
        },
        {
          tool: 'category_create',
          args: categoryArgs,
          build: () => buildCategoryCreateAction({ args: categoryArgs, now }),
        },
        {
          tool: 'theme_apply',
          args: themeArgs,
          build: () => buildThemeApplyAction({ args: themeArgs, now }),
        },
        {
          tool: 'inventory_create',
          args: inventoryArgs,
          build: () => buildInventoryCreateAction({ args: inventoryArgs, now }),
        },
        {
          tool: 'stock_in',
          args: stockInArgs,
          build: () => buildStockInAction({ args: stockInArgs, now }),
        },
        {
          tool: 'stock_adjust',
          args: adjustArgs,
          build: () => buildStockAdjustAction({ args: adjustArgs, now }),
        },
        // سند §۳ expansion writes, built through the shared simpleAction.
        ...(
          [
            ['item_update', { itemId: 'i1', price: 70000 }],
            ['menu_update', { menuId: 'm1', name: 'منوی جدید' }],
            ['category_update', { categoryId: 'c1', name: 'دسرها' }],
            [
              'recipe_upsert',
              {
                menuItemId: 'i1',
                recipe: {
                  suggested: true,
                  reason: 'رسپی استاندارد',
                  ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
                },
              },
            ],
            ['order_status', { orderId: 'o1', status: 'preparing' }],
            ['table_create', { label: 'میز ۱', capacity: 4 }],
            ['table_update', { tableId: 't1', capacity: 6 }],
            [
              'reservation_create',
              {
                tableId: 't1',
                customerName: 'علی',
                startsAt: '2026-12-27T19:00:00',
                endsAt: '2026-12-27T21:00:00',
                partySize: 2,
              },
            ],
            ['reservation_move', { reservationId: 'r1', partySize: 3 }],
            [
              'purchase_order_create',
              {
                supplierId: 's1',
                items: [{ itemId: 'i1', qty: 2, unit: 'kg', unitPrice: 1000 }],
              },
            ],
            ['purchase_order_approve', { purchaseOrderId: 'p1' }],
            [
              'purchase_receive',
              {
                purchaseOrderId: 'p1',
                idempotencyKey: 'k1',
                items: [{ purchaseOrderItemId: 'l1', qty: 1 }],
              },
            ],
            ['cash_register_create', { name: 'صندوق ۱' }],
            ['cash_register_update', { registerId: 'cr1', name: 'صندوق جدید' }],
            ['shift_start', { registerId: 'cr1', openingCash: 100000 }],
            ['shift_end', { closingCash: 90000, expectedCash: 100000 }],
            [
              'expense_create',
              { category: 'rent', amount: 1000, date: '2026-12-01' },
            ],
            ['expense_update', { expenseId: 'e1', amount: 2000 }],
            [
              'complaint_reply',
              { complaintId: 'cp1', reply: 'ممنون که گفتید' },
            ],
            [
              'rating_visibility',
              { ratingId: 'rt1', itemId: 'i1', visible: false },
            ],
            [
              'employee_register_assign',
              { employeeId: 'emp1', registerIds: ['cr1'] },
            ],
            [
              'debt_settle',
              { orderId: 'o1', amount: 5000, expectedBalance: 8000 },
            ],
          ] as [
            (typeof ASSISTANT_EXECUTABLE_TOOLS)[number],
            Record<string, unknown>,
          ][]
        ).map(([tool, args]) => ({
          tool,
          args,
          build: () =>
            simpleAction({
              tool,
              title: 'عنوان',
              description: 'شرح',
              changes: [{ label: 'نام', to: 'مقدار' }],
              args,
              now,
            }),
        })),
      ];
    }

    it('publishes one complete proposal for each of the eight write tools', () => {
      expect(ASSISTANT_ACTION_TTL_MS).toBe(5 * 60_000);
      const cases = proposalCases();
      expect(cases.map((entry) => entry.tool)).toEqual([
        ...ASSISTANT_EXECUTABLE_TOOLS,
      ]);
      for (const entry of cases) {
        const proposal = entry.build();
        expect(proposal.tool).toBe(entry.tool);
        // The arguments are echoed, not copied or normalised.
        expect(proposal.args).toBe(entry.args);
        expect(proposal.changes.length).toBeGreaterThan(0);
        for (const change of proposal.changes) {
          expect(change.label.trim()).not.toBe('');
          expect(change.to).not.toBe('');
        }
        expect(proposal.risk).toBeGreaterThanOrEqual(1);
        expect(proposal.expiresAt).toBe(expiresAt);
        // Risk 1/2 never asks for the typed phrase; risk-3 proposals (the
        // negative stock_adjust below and the sensitive expansion writes)
        // always carry it.
        if (proposal.risk === 3) {
          expect(proposal.confirmationText).toBe(ASSISTANT_CONFIRMATION_TEXT);
        } else {
          expect(proposal.confirmationText).toBeUndefined();
        }
        expect(undefinedKeys(proposal)).toEqual([]);
      }
    });

    it('omits the rows an optional argument did not carry', () => {
      const args = { name: 'کافه' };
      const proposal = buildMenuCreateAction({ args, now });
      expect(proposal.changes.map((change) => change.label)).toEqual(['نام']);
      const printedUndefined = proposal.changes.some(
        (change) => change.to === 'undefined',
      );
      expect(printedUndefined).toBe(false);
    });

    it('treats a null optional argument as absent, not as a blank row', () => {
      const proposal = buildMenuCreateAction({
        args: { name: 'کافه', theme: null, description: null },
        now,
      });
      expect(proposal.changes.map((change) => change.label)).toEqual(['نام']);
    });

    it('names the menu and the item from the resolved label, falling back to the id', () => {
      const named = buildCategoryCreateAction({
        args: { menuId: 'm1', name: 'نوشیدنی‌ها' },
        menuName: 'منوی کافه',
        now,
      });
      expect(named.changes[0]).toEqual({ label: 'منو', to: 'منوی کافه' });

      const unnamed = buildThemeApplyAction({
        args: { menuId: 'm1', theme: 'garden' },
        now,
      });
      expect(unnamed.changes).toEqual([
        { label: 'منو', to: 'm1' },
        { label: 'قالب', to: 'باغ' },
      ]);

      const stock = buildStockInAction({
        args: { itemId: 'i1', qty: 1, unit: 'kg', unitPrice: 1000 },
        now,
      });
      expect(stock.changes[0]).toEqual({ label: 'ماده اولیه', to: 'i1' });
    });

    it('emits the optional stock_in rows only when the arguments carried them', () => {
      const args = {
        itemId: 'i1',
        qty: 5,
        unit: 'kg',
        unitPrice: 120000,
        batchNumber: 'B-1',
        expiryDate: '2027-01-01',
      };
      const proposal = buildStockInAction({ args, now });
      expect(proposal.changes.map((change) => change.label)).toEqual([
        'ماده اولیه',
        'مقدار',
        'واحد',
        'قیمت هر واحد',
        'شماره بچ',
        'تاریخ انقضا',
      ]);
    });

    it('marks a negative stock_adjust as risk 3 and demands the fixed phrase', () => {
      expect(ASSISTANT_CONFIRMATION_TEXT).toBe('تأیید می‌کنم');
      const args = { itemId: 'i1', delta: -2, unit: 'kg' };
      const proposal = buildStockAdjustAction({ args, now });
      expect(proposal.risk).toBe(3);
      expect(proposal.confirmationText).toBe(ASSISTANT_CONFIRMATION_TEXT);
      expect(proposal.args).toBe(args);
      expect(proposal.expiresAt).toBe(expiresAt);
    });

    it('keeps a positive stock_adjust at risk 2 with no phrase', () => {
      const args = { itemId: 'i1', delta: 3, unit: 'kg' };
      const proposal = buildStockAdjustAction({ args, now });
      expect(proposal.risk).toBe(2);
      expect(proposal.confirmationText).toBeUndefined();
    });
  });

  describe('reports math reaches the assistant card (W0-05)', () => {
    const now = new Date('2026-10-16T12:00:00.000Z');

    /** A trend whose points sum to 500k while the all-time summary says 9,999,999. */
    function overviewFixture() {
      return {
        range: { from: null, to: null, trendDays: 7, truncated: false },
        sales: {
          summary: { revenue: { total: 9_999_999 } },
          trend: {
            days: 7,
            from: '2026-10-10',
            to: '2026-10-16',
            points: [
              { date: '2026-10-15', orders: 2, revenue: 300000 },
              { date: '2026-10-16', orders: 1, revenue: 200000 },
            ],
            totals: { orders: 3, revenue: 500000 },
            previous: { orders: 2, revenue: 150000 },
          },
        },
        breakdowns: {
          topItems: [
            { name: 'برگر', qty: 2, revenue: 300000 },
            { name: 'لاته', qty: 1, revenue: 200000 },
          ],
        },
        inventory: {
          totalValue: 12500000,
          // Deliberately different from the two low-stock rows below: the
          // card's "stocked items" is the whole pantry, not the alert list.
          itemCount: 18,
          consumedValue: 0,
          lowStockCount: 2,
          expiringCount: 3,
          lowStock: [
            {
              id: 'i1',
              name: 'برنج',
              currentStock: 1,
              minStock: 5,
              baseUnit: 'kg',
            },
            {
              id: 'i2',
              name: 'گوشت',
              currentStock: 0.5,
              minStock: 3,
              baseUnit: 'kg',
            },
          ],
          expiring: [],
        },
      };
    }

    it('maps revenue from the trend points, never from the all-time summary', () => {
      const fixture = overviewFixture();
      const input = salesReportInputFromOverview(fixture as never, 7, now);

      expect(input.revenue).toBe(300000 + 200000);
      expect(input.revenue).not.toBe(fixture.sales.summary.revenue.total);
      expect(input.orders).toBe(3);
      expect(input.previousRevenue).toBe(150000);
      expect(input.previousOrders).toBe(2);
      expect(input.topItems).toEqual([
        { label: 'برگر', value: 300000 },
        { label: 'لاته', value: 200000 },
      ]);
      expect(input.windowComplete).toBe(true);

      const card = buildSalesReport(input);
      expect(card.metrics[0].value).toBe('500,000');
      expect(card.metrics[0].value).not.toBe('9,999,999');
    });

    it('maps a reports customer insight into the card fields', () => {
      const insight: ReportsCustomerInsight = {
        days: 30,
        from: '2026-09-17',
        to: '2026-10-16',
        activeCustomers: 12,
        returningCustomers: 4,
        revenue: 600000,
        previousActiveCustomers: 10,
        previousRevenue: 500000,
        topCustomers: [{ label: 'علی', value: 120000 }],
      };

      expect(customerInsightInputFromReport(insight, now)).toEqual({
        days: 30,
        now,
        activeCustomers: 12,
        returningCustomers: 4,
        revenue: 600000,
        previousActiveCustomers: 10,
        topCustomers: [{ label: 'علی', value: 120000 }],
        windowComplete: true,
      });
    });

    it('maps the inventory section into the stock card', () => {
      const input = stockReportInputFromOverview(overviewFixture() as never);

      expect(input).toEqual({
        // Most urgent first, as the card did before its read moved to reports.
        lowStock: [
          { label: 'گوشت', value: '0.5 kg', qty: 0.5 },
          { label: 'برنج', value: '1 kg', qty: 1 },
        ],
        expiring: 3,
        totalValue: 12500000,
        itemCount: 18,
      });
    });

    it('stamps every report card with an ISO generatedAt from its input clock', () => {
      const cards = [
        buildSalesReport({
          days: 7,
          now,
          revenue: 0,
          orders: 0,
          previousRevenue: 0,
          previousOrders: 0,
          topItems: [],
          windowComplete: true,
        }),
        buildStockReport({
          lowStock: [],
          expiring: 0,
          totalValue: 0,
          itemCount: 0,
          now,
        }),
        buildInventorySearchReport({ items: [], now }),
        buildCustomerInsight({
          days: 30,
          now,
          activeCustomers: 0,
          returningCustomers: 0,
          revenue: 0,
          previousActiveCustomers: 0,
          topCustomers: [],
          windowComplete: true,
        }),
        buildRecipeLookupReport({
          itemName: 'لاته',
          hasRecipe: false,
          ingredients: [],
          totalCost: 0,
          now,
        }),
        buildThemeSuggestionReport({ recommended: 'garden', now }),
        buildMenuEngineeringReport({ matrix: matrix(), now }),
      ];

      for (const card of cards) {
        expect(card.generatedAt).toBe(now.toISOString());
      }
    });
  });

  describe('validateToolArgs error shape', () => {
    it('throws a Nest BadRequestException carrying the bare i18n key', () => {
      try {
        validateToolArgs('stock_audit', { nope: 1 });
      } catch (err) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect(keyOf(err)).toBe('assistant.invalid_tool_args');
      }
    });
  });

  describe('proposal hashes', () => {
    it('hashes args independently of object key order', () => {
      expect(canonicalArgsHash({ a: 1, b: { x: 'x', y: 2 } })).toBe(
        canonicalArgsHash({ b: { y: 2, x: 'x' }, a: 1 }),
      );
    });

    it('preserves array order in args', () => {
      expect(canonicalArgsHash({ itemIds: ['a', 'b'] })).not.toBe(
        canonicalArgsHash({ itemIds: ['b', 'a'] }),
      );
    });

    it('excludes the top-level recipe from the args hash', () => {
      const base = { name: 'لاته', price: 60000 };
      expect(canonicalArgsHash({ ...base, recipe: { create: true } })).toBe(
        canonicalArgsHash(base),
      );
    });

    it('distinguishes a number from the same text and detects value changes', () => {
      expect(canonicalArgsHash({ qty: 3 })).not.toBe(
        canonicalArgsHash({ qty: '3' }),
      );
      expect(canonicalArgsHash({ qty: 3 })).not.toBe(
        canonicalArgsHash({ qty: 4 }),
      );
    });

    it('hashes a recipe independently of ingredient order', () => {
      const shir = { name: 'شیر', qty: 200, unit: 'ml' };
      const ykh = { name: 'یخ', qty: 3, unit: 'عدد' };
      expect(canonicalRecipeHash([shir, ykh])).toBe(
        canonicalRecipeHash([ykh, shir]),
      );
    });

    it('detects a changed quantity or an extra ingredient in a recipe', () => {
      const shir = { name: 'شیر', qty: 200, unit: 'ml' };
      expect(canonicalRecipeHash([shir])).not.toBe(
        canonicalRecipeHash([{ ...shir, qty: 300 }]),
      );
      expect(canonicalRecipeHash([shir])).not.toBe(
        canonicalRecipeHash([shir, { name: 'یخ', qty: 3, unit: 'عدد' }]),
      );
    });

    it('reads only the proposal triple from a recipe ingredient', () => {
      expect(
        recipeTriples([
          {
            name: 'شیر',
            qty: 200,
            unit: 'ml',
            inventoryItemId: 'i1',
            createIfMissing: false,
          },
        ]),
      ).toEqual([{ name: 'شیر', qty: 200, unit: 'ml' }]);
    });
  });
});
