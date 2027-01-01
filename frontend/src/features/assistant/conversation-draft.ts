import type {
  AssistantClarification,
  AssistantEvidence,
  AssistantGrounding,
  AssistantMessage,
  AssistantRecipeBlock,
  AssistantRecipeIngredient,
  AssistantReport,
  ProposedAction,
  ProposedActionDraft,
  ReportMetric,
  ReportRow,
} from "./types";
import type {
  AssistantExecuteRecipe,
  AssistantTurnResponse,
} from "./wire";

/**
 * Pure helpers for the two halves of a server-backed conversation:
 *
 * 1. **Reading one back.** `turnsToMessages` maps the stored turns of
 *    `GET /assistant/conversations/:id` into the `AssistantMessage[]` the chat
 *    column renders, so a reloaded report or action card looks exactly as it did
 *    when it was first answered. A stored payload is `unknown` — nothing
 *    validated it on the way back into the database — so every field is narrowed
 *    here and a malformed one is **dropped** rather than allowed to throw inside
 *    a render.
 * 2. **Sending one out.** `toExecuteRecipe` turns the resolved §3 block plus the
 *    owner's per-material decision into the §2b execute shape. It is the only
 *    place a `createIfMissing` is ever written, because that flag is a promise:
 *    `true` creates an inventory row, and a material the owner unticked has to
 *    travel as `false` so the server rejects the whole list instead of silently
 *    inventing the row.
 *
 * No DOM and no React, so all of it is unit-tested in
 * `conversation-draft.spec.ts` (see `CONVENTIONS-frontend.md`).
 */

// ------------------------------------------------------------------- narrowing

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

// ---------------------------------------------------------------------- recipe

/** One resolved material, or `undefined` if any of its fields is malformed. */
export function toRecipeIngredient(
  value: unknown
): AssistantRecipeIngredient | undefined {
  if (!isRecord(value)) return undefined;

  const name = asString(value.name);
  const qty = asNumber(value.qty);
  const unit = asString(value.unit);
  const matched = value.matched;
  const inventoryItemId = value.inventoryItemId;
  const currentStock = asNumber(value.currentStock);
  const baseUnit = asString(value.baseUnit);
  const unitPrice = asNumber(value.unitPrice);

  if (name === undefined || qty === undefined || unit === undefined) {
    return undefined;
  }
  if (typeof matched !== "boolean") return undefined;
  // `null` means unmatched; a non-string, non-null id is not a value the card
  // can act on.
  if (!(inventoryItemId === null || typeof inventoryItemId === "string")) {
    return undefined;
  }
  if (
    currentStock === undefined ||
    baseUnit === undefined ||
    unitPrice === undefined
  ) {
    return undefined;
  }

  return {
    name,
    qty,
    unit,
    matched,
    inventoryItemId,
    currentStock,
    baseUnit,
    unitPrice,
  };
}

/**
 * The whole §3 block, or `undefined`. One malformed material drops the entire
 * recipe rather than half of it: a recipe that lists four materials and
 * silently creates three is worse than one that is not offered at all.
 */
export function toRecipeBlock(
  value: unknown
): AssistantRecipeBlock | undefined {
  if (!isRecord(value)) return undefined;

  const suggested = value.suggested;
  const reason = asString(value.reason);
  if (typeof suggested !== "boolean" || reason === undefined) return undefined;
  if (!Array.isArray(value.ingredients) || value.ingredients.length === 0) {
    return undefined;
  }

  const ingredients: AssistantRecipeIngredient[] = [];
  for (const entry of value.ingredients) {
    const ingredient = toRecipeIngredient(entry);
    if (!ingredient) return undefined;
    ingredients.push(ingredient);
  }

  return { suggested, reason, ingredients };
}

// ---------------------------------------------------------------------- report

/** A stored report card, or `undefined` — never a half-rendered card. */
export function toReport(value: unknown): AssistantReport | undefined {
  if (!isRecord(value)) return undefined;

  const title = asString(value.title);
  // `period` is optional since guide reports stopped carrying one: a missing
  // (or non-string) period drops only the period, never the whole card.
  const period = asString(value.period);
  if (title === undefined) return undefined;
  if (!Array.isArray(value.metrics)) return undefined;

  const metrics: ReportMetric[] = [];
  for (const entry of value.metrics) {
    if (!isRecord(entry)) return undefined;
    const label = asString(entry.label);
    const metric = asString(entry.value);
    if (label === undefined || metric === undefined) return undefined;
    const delta = asString(entry.delta);
    const tone = entry.tone;
    metrics.push({
      label,
      value: metric,
      ...(delta !== undefined ? { delta } : {}),
      ...(tone === "up" || tone === "down" || tone === "flat" ? { tone } : {}),
    });
  }

  let rows: ReportRow[] | undefined;
  if (value.rows !== undefined) {
    if (!Array.isArray(value.rows)) return undefined;
    const parsed: ReportRow[] = [];
    for (const entry of value.rows) {
      if (!isRecord(entry)) return undefined;
      const label = asString(entry.label);
      const metric = asString(entry.value);
      const share = asNumber(entry.share);
      if (label === undefined || metric === undefined || share === undefined) {
        return undefined;
      }
      parsed.push({ label, value: metric, share });
    }
    rows = parsed;
  }

  const footer = asString(value.footer);
  const generatedAt = asString(value.generatedAt);
  const truncated = value.truncated;
  const totalRows = asNumber(value.totalRows);

  return {
    title,
    ...(period !== undefined ? { period } : {}),
    metrics,
    ...(rows ? { rows } : {}),
    ...(footer !== undefined ? { footer } : {}),
    ...(generatedAt !== undefined ? { generatedAt } : {}),
    ...(typeof truncated === "boolean" ? { truncated } : {}),
    ...(totalRows !== undefined ? { totalRows } : {}),
  };
}

// ---------------------------------------------------------------------- action

/** A stored proposal, or `undefined`. See `toReport` for the drop rule. */
export function toActionDraft(
  value: unknown
): ProposedActionDraft | undefined {
  if (!isRecord(value)) return undefined;

  const tool = asString(value.tool);
  const title = asString(value.title);
  const description = asString(value.description);
  if (tool === undefined || title === undefined || description === undefined) {
    return undefined;
  }
  if (!Array.isArray(value.changes)) return undefined;

  const changes: ProposedAction["changes"] = [];
  for (const entry of value.changes) {
    if (!isRecord(entry)) return undefined;
    const label = asString(entry.label);
    const to = asString(entry.to);
    if (label === undefined || to === undefined) return undefined;
    const from = asString(entry.from);
    changes.push({ label, to, ...(from !== undefined ? { from } : {}) });
  }

  const recipe =
    value.recipe === undefined ? undefined : toRecipeBlock(value.recipe);
  const args = isRecord(value.args) ? value.args : undefined;
  const actionId = asString(value.actionId);
  const expiresAt = asString(value.expiresAt);
  const confirmationText = asString(value.confirmationText);
  // A turn stored before risk was on the wire is a low-risk legacy proposal;
  // an unrecognised number is not a reason to throw the whole card away.
  const risk = value.risk;

  return {
    tool,
    title,
    description,
    changes,
    risk: risk === 1 || risk === 2 || risk === 3 ? risk : 1,
    ...(actionId !== undefined ? { actionId } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(confirmationText !== undefined ? { confirmationText } : {}),
    ...(recipe ? { recipe } : {}),
    ...(args ? { args } : {}),
  };
}

/**
 * Expiry is a deadline, not a countdown: an absent or malformed `expiresAt`
 * leaves the card confirmable, because guessing "expired" would hide a valid
 * proposal and guessing "valid" would be caught by the server anyway.
 */
export function isActionExpired(
  expiresAt: string | undefined,
  now: number = Date.now()
): boolean {
  if (!expiresAt) return false;
  const deadline = Date.parse(expiresAt);
  return Number.isFinite(deadline) && deadline <= now;
}

/** Persian digit clock time in the dashboard's Asia/Tehran timezone. */
const EXPIRY_TIME = new Intl.DateTimeFormat("fa-IR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
});

/** The deadline shown on the card, or `''` when it cannot be parsed. */
export function formatActionExpiry(expiresAt: string | undefined): string {
  if (!expiresAt) return "";
  const timestamp = Date.parse(expiresAt);
  if (!Number.isFinite(timestamp)) return "";
  return EXPIRY_TIME.format(new Date(timestamp));
}

// ------------------------------------------------------- clarification/evidence

/** A stored clarification card, or `undefined` — malformed options are dropped. */
export function toClarification(
  value: unknown
): AssistantClarification | undefined {
  if (!isRecord(value)) return undefined;
  const id = asString(value.id);
  const question = asString(value.question);
  const expiresAt = asString(value.expiresAt);
  if (id === undefined || question === undefined || expiresAt === undefined) {
    return undefined;
  }
  if (!Array.isArray(value.options)) return undefined;
  const options = value.options.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const optionId = asString(entry.id);
    const label = asString(entry.label);
    if (optionId === undefined || label === undefined) return [];
    const hint = asString(entry.hint);
    return [{ id: optionId, label, ...(hint !== undefined ? { hint } : {}) }];
  });
  if (options.length === 0) return undefined;
  return { id, question, options, expiresAt };
}

/** Stored evidence entries, each narrowed field by field. */
export function toEvidenceList(value: unknown): AssistantEvidence[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const id = asString(entry.id);
    const generatedAt = asString(entry.generatedAt);
    if (id === undefined || generatedAt === undefined) return [];
    const kind = entry.kind;
    const tool = asString(entry.tool);
    const sourcePath = asString(entry.sourcePath);
    const chunkId = asString(entry.chunkId);
    const rowCount = asNumber(entry.rowCount);
    const sourceIds = Array.isArray(entry.sourceIds)
      ? entry.sourceIds.filter(
          (item): item is string => typeof item === "string"
        )
      : undefined;
    const windowFrom = isRecord(entry.window)
      ? asString(entry.window.from)
      : undefined;
    const windowTo = isRecord(entry.window)
      ? asString(entry.window.to)
      : undefined;
    return [
      {
        id,
        generatedAt,
        kind:
          kind === "document" || kind === "computed" || kind === "tool"
            ? kind
            : "tool",
        ...(tool !== undefined ? { tool } : {}),
        ...(isRecord(entry.args) ? { args: entry.args } : {}),
        ...(windowFrom !== undefined && windowTo !== undefined
          ? { window: { from: windowFrom, to: windowTo } }
          : {}),
        ...(rowCount !== undefined ? { rowCount } : {}),
        ...(sourcePath !== undefined ? { sourcePath } : {}),
        ...(chunkId !== undefined ? { chunkId } : {}),
        ...(sourceIds && sourceIds.length > 0 ? { sourceIds } : {}),
      } satisfies AssistantEvidence,
    ];
  });
  return entries.length > 0 ? entries : undefined;
}

/** A stored grounding verdict, or `undefined` when any field is malformed. */
export function toGrounding(value: unknown): AssistantGrounding | undefined {
  if (!isRecord(value)) return undefined;
  const status = value.status;
  const numericCheck = value.numericCheck;
  const citationCheck = value.citationCheck;
  const evidenceCount = asNumber(value.evidenceCount);
  if (
    (status !== "verified" && status !== "partial" && status !== "unverified") ||
    (numericCheck !== "passed" &&
      numericCheck !== "failed" &&
      numericCheck !== "n/a") ||
    (citationCheck !== "passed" &&
      citationCheck !== "failed" &&
      citationCheck !== "n/a") ||
    evidenceCount === undefined
  ) {
    return undefined;
  }
  return { status, numericCheck, citationCheck, evidenceCount };
}

// ---------------------------------------------------------------------- turns

/**
 * Stored turns → the messages the chat column renders.
 *
 * The turn's own `createdAt` becomes the message id, which is what makes a
 * reloaded conversation stable: React keeps the same key for a turn that is
 * still on screen, so a card is never remounted while the owner reads it. Two
 * turns written inside the same millisecond would collide, so a repeat falls
 * back to the slice's monotonic counter — and the counter's end value is
 * returned with the messages, because a caller that replaced `messages`
 * without advancing it would hand the next turn a duplicate id.
 *
 * `startId` is that counter's current value; `nextId` in the returned pair is
 * where it must resume.
 */
export function turnsToMessages(
  turns: AssistantTurnResponse[],
  startId = 1
): { messages: AssistantMessage[]; nextId: number } {
  if (!Array.isArray(turns)) return { messages: [], nextId: startId };

  const messages: AssistantMessage[] = [];
  const taken = new Set<string>();
  let nextId = startId;

  for (const turn of turns) {
    const raw: unknown = turn;
    if (!isRecord(raw)) continue;

    const text = asString(raw.text);
    const role = raw.role;
    if (text === undefined || (role !== "user" && role !== "assistant")) {
      continue;
    }

    const createdAt = asString(raw.createdAt);
    let id: string;
    if (createdAt !== undefined && !taken.has(createdAt)) {
      id = createdAt;
    } else {
      id = `msg-${nextId}`;
      nextId += 1;
    }
    taken.add(id);

    const report = raw.report === undefined ? undefined : toReport(raw.report);
    const draft =
      raw.action === undefined ? undefined : toActionDraft(raw.action);
    // Persisted grounded-answer fields (سند §۵): a reload re-renders the same
    // clarification choices, sources and verdict the owner saw live.
    const clarification =
      raw.clarification === undefined
        ? undefined
        : toClarification(raw.clarification);
    const evidence =
      raw.evidence === undefined ? undefined : toEvidenceList(raw.evidence);
    const grounding =
      raw.grounding === undefined ? undefined : toGrounding(raw.grounding);
    const truncated = raw.truncated === true ? true : undefined;
    // The decision lives beside the draft on the stored turn, not inside it.
    // Absence means undecided, so a reload never re-offers «تأیید و اجرا» for a
    // change that was already applied or dismissed (W0-07).
    const decision = raw.actionStatus;
    const status: ProposedAction["status"] =
      decision === "applied" || decision === "dismissed" ? decision : "pending";

    messages.push({
      id,
      role,
      text,
      ...(report ? { report } : {}),
      ...(clarification ? { clarification } : {}),
      ...(evidence ? { evidence } : {}),
      ...(grounding ? { grounding } : {}),
      ...(truncated ? { truncated } : {}),
      ...(draft
        ? {
            action: {
              ...draft,
              args: draft.args ?? {},
              // Keyed off the message id, so `actionConfirmed` /
              // `actionDismissed` / `actionFailed` find exactly one card.
              // The server's `actionId` travels separately and is echoed back
              // on execute — this key is never sent over the wire.
              id: `action-${id}`,
              status,
            },
          }
        : {}),
    });
  }

  return { messages, nextId };
}

// ------------------------------------------------------------- execute failure

export type ExecuteFailureKind = "unknown-result" | "rejected";

/**
 * Did the server answer, or did the wire go quiet mid-execute (§3.3)?
 *
 * Thunks reject with the bare envelope (`handleError`), so a numeric
 * `statusCode` means the server responded and refused — the change is
 * known not to stand. Anything else (the fallback string, a network
 * `Error`, `undefined`) means no answer arrived: the write may or may not
 * have landed, so the card must say «نامشخص», recover the conversation
 * state first, and only retry with the same `actionId`.
 */
export function classifyExecuteFailure(err: unknown): ExecuteFailureKind {
  if (typeof err === "object" && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.statusCode === "number" && Number.isFinite(record.statusCode)) {
      return "rejected";
    }
    const response = record.response;
    if (typeof response === "object" && response !== null) {
      const data = (response as Record<string, unknown>).data;
      if (typeof data === "object" && data !== null) {
        const statusCode = (data as Record<string, unknown>).statusCode;
        if (typeof statusCode === "number" && Number.isFinite(statusCode)) {
          return "rejected";
        }
      }
      const status = (response as Record<string, unknown>).status;
      if (typeof status === "number" && Number.isFinite(status)) {
        return "rejected";
      }
    }
  }
  return "unknown-result";
}

// -------------------------------------------------------------------- recipe UI

/** Which materials the owner wants created, keyed by position in the array. */
export type RecipeSelection = Readonly<Record<number, boolean>>;

/** A server-sent material carrying the owner's decision for it. */
export type RecipeChoice = AssistantRecipeIngredient & { selected: boolean };

/**
 * Everything starts selected: the assistant already told the owner which
 * materials it needs, and an unticked box that the owner did not untick is a
 * silent omission. Turning one OFF is the decision that has to be deliberate.
 */
export function initialRecipeSelection(
  block: AssistantRecipeBlock
): RecipeSelection {
  const selection: Record<number, boolean> = {};
  block.ingredients.forEach((_, index) => {
    selection[index] = true;
  });
  return selection;
}

/**
 * The server's array, in the server's order, with the owner's boxes merged in.
 *
 * Toggling a checkbox must never reorder or drop a row: the keys React renders
 * and the positions the selection map is keyed by are the same positions in the
 * same array, so the two cannot drift apart.
 */
export function mergeSelectionFor(
  ingredients: AssistantRecipeIngredient[],
  selected: RecipeSelection
): RecipeChoice[] {
  if (!Array.isArray(ingredients)) return [];
  return ingredients.map((ingredient, index) => {
    const chosen: boolean | undefined = selected?.[index];
    return { ...ingredient, selected: chosen ?? true };
  });
}

/**
 * The §2b execute payload, or `undefined` when the owner declined the recipe.
 *
 * Declining returns `undefined` rather than `{ create: false }` so the card can
 * leave the `recipe` key off `args` entirely — which is what makes the server
 * create the menu item and stop (contract §5.1).
 *
 * Per material:
 * - it resolved to an inventory item → `inventoryItemId` and **no**
 *   `createIfMissing` (the server rejects both together);
 * - it did not, and the owner kept the box → `createIfMissing: true`;
 * - it did not, and the owner cleared the box → `createIfMissing: false`, which
 *   is a `400 assistant.recipe_ingredient_missing` — an explicit refusal, not a
 *   silent skip;
 * - it claims to be matched but carries no id → `false` as well, because
 *   creating a duplicate inventory row is the one outcome worse than an error.
 */
export function toExecuteRecipe(
  block: AssistantRecipeBlock | undefined,
  choices: RecipeChoice[],
  create = true
): AssistantExecuteRecipe | undefined {
  if (!block || !create) return undefined;

  const rows = Array.isArray(choices) ? choices : [];

  return {
    create: true,
    ingredients: block.ingredients.map((ingredient, index) => {
      const choice: RecipeChoice | undefined = rows[index];
      const base = {
        name: ingredient.name,
        qty: ingredient.qty,
        unit: ingredient.unit,
      };

      if (ingredient.inventoryItemId) {
        return { ...base, inventoryItemId: ingredient.inventoryItemId };
      }

      const createIfMissing =
        ingredient.matched || choice === undefined ? false : choice.selected;

      return { ...base, createIfMissing };
    }),
  };
}