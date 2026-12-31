/**
 * Bounded memory of one assistant conversation (#265 / W1-01).
 *
 * The stored turns are the transcript; this is the small, cheap digest put back
 * into the model prompt so a follow-up like «قیمتش رو کم کن» can resolve the
 * item the thread was already talking about. It is deliberately not a second
 * transcript: only ids that were already resolved, the last tool intent and a
 * handful of numbers survive, oldest first, under a hard size budget.
 *
 * The value is stored as JSON on the conversation row, so it is read and written
 * strictly by `{ id, userId }` (see `AssistantConversationService`) and can
 * never cross a thread or a tenant.
 */

/** The kinds of row an id in memory may point at. */
export const ASSISTANT_MEMORY_ENTITY_KINDS = [
  'menu',
  'category',
  'item',
  'inventory',
  'order',
  'table',
  'reservation',
  'purchase',
  'supplier',
  'register',
  'employee',
  'complaint',
  'expense',
] as const;

export type AssistantMemoryEntityKind =
  (typeof ASSISTANT_MEMORY_ENTITY_KINDS)[number];

/** Newest entries kept per list; the oldest are dropped first. */
export const ASSISTANT_MEMORY_MAX_ENTITIES = 8;
export const ASSISTANT_MEMORY_MAX_NUMBERS = 6;

/**
 * Hard cap on the serialised memory, in characters.
 *
 * The prompt pays for every character on every turn, so this is the real bound:
 * the entry counts above are only the first trim, and a thread that accumulates
 * long Persian labels is cut here too, oldest entry first.
 */
export const ASSISTANT_MEMORY_MAX_CHARS = 1_000;

/** One id the conversation already resolved, with the name the owner used. */
export interface AssistantMemoryEntity {
  kind: AssistantMemoryEntityKind;
  id: string;
  /** The owner-facing name; empty when only an id was ever known. */
  label: string;
}

/** One number the conversation already reported, kept as printed. */
export interface AssistantMemoryNumber {
  label: string;
  value: string;
}

/** Everything remembered about one conversation. */
export interface AssistantMemory {
  /** Successful exchanges recorded on this thread. */
  turns: number;
  /** The last tool the owner's question reached, e.g. `recipe_lookup`. */
  lastIntent?: string;
  entities: AssistantMemoryEntity[];
  numbers: AssistantMemoryNumber[];
  /** True once anything was dropped to stay within budget. */
  truncated: boolean;
}

/** One successful turn, as the caller hands it in. */
export interface AssistantMemoryUpdate {
  lastIntent?: string;
  entities?: AssistantMemoryEntity[];
  numbers?: AssistantMemoryNumber[];
}

export function emptyMemory(): AssistantMemory {
  return { turns: 0, entities: [], numbers: [], truncated: false };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isEntityKind(value: unknown): value is AssistantMemoryEntityKind {
  return (
    typeof value === 'string' &&
    (ASSISTANT_MEMORY_ENTITY_KINDS as readonly string[]).includes(value)
  );
}

/**
 * Stored JSON → memory, always within the budget.
 *
 * The column is opaque JSON: an old row, a hand-edited value or a shape from a
 * future version must read as "nothing remembered", never throw inside a chat
 * turn. Only well-formed entries survive; a missing field gets its default.
 * The result is passed through {@link bound} so a row written before the caps
 * existed (or edited by hand) cannot blow the prompt budget: the budget is an
 * invariant of everything that reaches the model, not only of fresh writes.
 */
export function readMemoryValue(raw: unknown): AssistantMemory {
  if (!isRecord(raw)) return emptyMemory();
  const entities: AssistantMemoryEntity[] = [];
  for (const entry of Array.isArray(raw.entities) ? raw.entities : []) {
    if (!isRecord(entry)) continue;
    const kind = entry.kind;
    const id = text(entry.id);
    if (!isEntityKind(kind) || !id) continue;
    entities.push({ kind, id, label: text(entry.label) });
  }
  const numbers: AssistantMemoryNumber[] = [];
  for (const entry of Array.isArray(raw.numbers) ? raw.numbers : []) {
    if (!isRecord(entry)) continue;
    const label = text(entry.label);
    const value = text(entry.value);
    if (label && value) numbers.push({ label, value });
  }
  const storedTurns = raw.turns;
  const turns =
    typeof storedTurns === 'number' &&
    Number.isFinite(storedTurns) &&
    storedTurns >= 0
      ? Math.floor(storedTurns)
      : 0;
  const lastIntent = text(raw.lastIntent);
  // `bound` is a hoisted declaration below; it never calls back into here.
  return bound({
    turns,
    ...(lastIntent ? { lastIntent } : {}),
    entities,
    numbers,
    truncated: raw.truncated === true,
  });
}

/**
 * The previous memory plus one successful turn, trimmed to budget.
 *
 * Entities are keyed by `kind:id` and numbers by label: re-discussing the same
 * item moves it to the end instead of duplicating it, so the cap always drops
 * what was mentioned longest ago.
 */
export function mergeMemory(
  previous: AssistantMemory | null | undefined,
  update: AssistantMemoryUpdate,
): AssistantMemory {
  const base = previous ?? emptyMemory();
  const entities = [...base.entities];
  for (const entity of update.entities ?? []) {
    const index = entities.findIndex(
      (row) => row.kind === entity.kind && row.id === entity.id,
    );
    if (index >= 0) entities.splice(index, 1);
    entities.push({
      kind: entity.kind,
      id: entity.id,
      label: entity.label.trim(),
    });
  }
  const numbers = [...base.numbers];
  for (const number of update.numbers ?? []) {
    const index = numbers.findIndex((row) => row.label === number.label);
    if (index >= 0) numbers.splice(index, 1);
    numbers.push({ label: number.label, value: number.value });
  }
  const lastIntent = update.lastIntent ?? base.lastIntent;
  return bound({
    turns: base.turns + 1,
    ...(lastIntent ? { lastIntent } : {}),
    entities,
    numbers,
    truncated: base.truncated,
  });
}

/** Drops the oldest entries until every cap holds; truncation is sticky. */
function bound(memory: AssistantMemory): AssistantMemory {
  const entities = [...memory.entities];
  const numbers = [...memory.numbers];
  let truncated = memory.truncated;
  while (entities.length > ASSISTANT_MEMORY_MAX_ENTITIES) {
    entities.shift();
    truncated = true;
  }
  while (numbers.length > ASSISTANT_MEMORY_MAX_NUMBERS) {
    numbers.shift();
    truncated = true;
  }
  const serialized = (): string =>
    JSON.stringify({ ...memory, entities, numbers, truncated });
  while (serialized().length > ASSISTANT_MEMORY_MAX_CHARS) {
    // Entities first: an id is the most expensive entry and the one a later
    // turn can rediscover from a name, while a reported number cannot.
    if (entities.length > 0) entities.shift();
    else if (numbers.length > 0) numbers.shift();
    else break;
    truncated = true;
  }
  return { ...memory, entities, numbers, truncated };
}

/**
 * Longest single memory field that reaches the model message.
 *
 * One label is untrusted text derived from tool arguments; the cap keeps a
 * single value from crowding out the rest of the prompt.
 */
export const ASSISTANT_MEMORY_FIELD_MAX_CHARS = 80;

/**
 * One stored string, made safe to interpolate into a model message.
 *
 * Memory is derived from model tool arguments, so it is untrusted text inside a
 * higher-authority system message: a newline could end the bullet and start a
 * fake instruction line, and a quote or backtick could close the quoting. Every
 * field is flattened to one line, stripped of quotes and capped. Nothing here
 * is translated or reordered; the facts are kept, the framing characters are
 * not.
 */
function safeField(value: string): string {
  // Control characters first: \n, \r and \t are the line breaks a value could
  // use to impersonate a line of this message. A loop rather than a regex
  // because a regex literal holding control characters trips no-control-regex.
  let flattened = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
    flattened += control ? ' ' : char;
  }
  return flattened
    .replace(/\s+/g, ' ')
    .replace(/["'`]/g, '')
    .trim()
    .slice(0, ASSISTANT_MEMORY_FIELD_MAX_CHARS);
}

/**
 * What the model is told about earlier turns, or `null` when there is nothing
 * worth a token.
 *
 * English like the system prompt: this is addressed to the model, not to the
 * owner. The truncation note is the exposed budget flag: when memory was cut,
 * the model is told it may be missing something and should ask instead of
 * inventing.
 */
export function buildMemoryContext(memory: AssistantMemory): string | null {
  if (
    !memory.lastIntent &&
    memory.entities.length === 0 &&
    memory.numbers.length === 0
  ) {
    return null;
  }
  const lines = [
    'Conversation memory from earlier turns in this thread. Reuse it instead of asking the owner to repeat themselves:',
  ];
  if (memory.lastIntent) {
    lines.push(`- last intent: ${safeField(memory.lastIntent)}`);
  }
  if (memory.entities.length > 0) {
    const resolved = memory.entities
      .map((entity) => {
        const name = entity.label ? `"${safeField(entity.label)}" ` : '';
        return `${entity.kind} ${name}= ${safeField(entity.id)}`;
      })
      .join('; ');
    lines.push(`- already resolved: ${resolved}`);
  }
  if (memory.numbers.length > 0) {
    const printed = memory.numbers
      .map((number) => {
        const label = safeField(number.label);
        const value = safeField(number.value);
        return `${label} = ${value}`;
      })
      .join('; ');
    lines.push(`- key numbers: ${printed}`);
  }
  if (memory.truncated) {
    lines.push(
      '- note: older memory was dropped to fit the context budget; if something needed is missing, ask one short question instead of guessing.',
    );
  }
  return lines.join('\n');
}

/**
 * The ids a tool actually resolved this turn, ready for memory.
 *
 * `proposed` is the model payload and `resolved` the copy after name→id
 * resolution, so a `itemName` the owner said becomes the label of the id it
 * matched. Only keys the tool registry defines are read; an id that appears
 * twice in one payload is kept once, with a label if either copy had one.
 */
export function memoryEntitiesFromArgs(
  proposed: Record<string, unknown>,
  resolved: Record<string, unknown>,
): AssistantMemoryEntity[] {
  const candidates: AssistantMemoryEntity[] = [];
  const add = (
    kind: AssistantMemoryEntityKind,
    id: unknown,
    label: unknown,
  ): void => {
    const value = text(id);
    if (value) candidates.push({ kind, id: value, label: text(label) });
  };
  if (proposed.orderNumber)
    add('order', resolved.orderId, proposed.orderNumber);
  if (proposed.tableLabel) add('table', resolved.tableId, proposed.tableLabel);
  if (proposed.registerName)
    add('register', resolved.registerId, proposed.registerName);
  if (proposed.employeeName)
    add('employee', resolved.employeeId, proposed.employeeName);
  if (proposed.supplierName)
    add('supplier', resolved.supplierId, proposed.supplierName);
  if (proposed.customerName) {
    add('reservation', resolved.reservationId, proposed.customerName);
    add('order', resolved.orderId, proposed.customerName);
  }
  if (proposed.complaintType)
    add('complaint', resolved.complaintId, proposed.complaintType);
  if (proposed.menuName) add('menu', resolved.menuId, proposed.menuName);
  if (proposed.categoryName)
    add('category', resolved.categoryId, proposed.categoryName);
  if (proposed.itemName) add('item', resolved.menuItemId, proposed.itemName);
  if (proposed.itemName) add('inventory', resolved.itemId, proposed.itemName);
  if (Array.isArray(resolved.itemIds)) {
    // Only the id the name resolved to is labelled with it; ids the model
    // already passed keep no label rather than all being called the same name.
    const proposedIds = new Set(
      (Array.isArray(proposed.itemIds) ? proposed.itemIds : []).filter(
        (id): id is string => typeof id === 'string',
      ),
    );
    for (const raw of resolved.itemIds) {
      const id = typeof raw === 'string' ? raw : '';
      if (!id) continue;
      // Only ids that were resolved from a name (not passed directly by the
      // model) are verified; direct ids stay out of memory (#581).
      if (proposedIds.has(id)) continue;
      add('item', id, proposed.itemName);
    }
  }
  const byKey = new Map<string, AssistantMemoryEntity>();
  for (const entity of candidates) {
    const key = `${entity.kind}:${entity.id}`;
    const existing = byKey.get(key);
    if (!existing || (!existing.label && entity.label)) byKey.set(key, entity);
  }
  return [...byKey.values()];
}

/** Report metrics as memory numbers; entries without both halves are skipped. */
export function memoryNumbersFromMetrics(
  metrics: readonly { label: string; value: string }[] | undefined,
): AssistantMemoryNumber[] {
  const numbers: AssistantMemoryNumber[] = [];
  for (const metric of metrics ?? []) {
    const label = metric.label.trim();
    const value = metric.value.trim();
    if (label && value) numbers.push({ label, value });
  }
  return numbers;
}
