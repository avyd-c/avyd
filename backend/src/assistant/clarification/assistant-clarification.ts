import { randomUUID } from 'crypto';

/**
 * One choice offered when a name the model used matched several owned rows
 * (#266 / W1-06).
 *
 * `id` is the resolved row's own UUID, so a client that sends it back (or a
 * human reading the card) is pointing at exactly one stored row. `label` is the
 * owner-facing name and `hint` is where the row lives (menu / category), which
 * is the only thing that distinguishes two items with the same name.
 *
 * Additive on the wire: `POST /assistant/message` gains an optional
 * `clarification` block, and a client that does not know the field still reads
 * `text` and renders the ordinary bubble.
 */
export interface AssistantClarificationOption {
  id: string;
  label: string;
  hint?: string;
}

/**
 * The card returned instead of a tool result when resolution was ambiguous.
 *
 * No tool ran and no proposal was stored: the clarification IS the answer of
 * that turn. `expiresAt` bounds how long the choice is meaningful, exactly as
 * the proposal expiry does; a stale choice is re-asked, never guessed.
 */
export interface AssistantClarification {
  id: string;
  question: string;
  /** Two to five owned candidates, in the order the resolver found them. */
  options: AssistantClarificationOption[];
  expiresAt: string;
}

/**
 * How long a clarification stays offerable: five minutes, the same window a
 * proposal lives, so one clock governs both halves of an assistant exchange.
 */
export const ASSISTANT_CLARIFICATION_TTL_MS = 5 * 60_000;

/** The documented option bounds: ambiguity means at least two, a card fits five. */
export const ASSISTANT_CLARIFICATION_MIN_OPTIONS = 2;
export const ASSISTANT_CLARIFICATION_MAX_OPTIONS = 5;

/**
 * A name matched more than one row this owner holds.
 *
 * Raised by the resolver and caught by `AssistantService.message`, which turns
 * it into the clarification card. It carries the candidates rather than a
 * rendered sentence so the caller decides the language and the wire shape; its
 * `message` is the i18n key, never a Persian sentence (the exception filter
 * would not translate an arbitrary Error anyway).
 */
export class AssistantAmbiguousTargetError extends Error {
  constructor(
    readonly matches: AssistantClarificationOption[],
    /**
     * The interrupted call, so the owner's choice can RESUME it (سند §۵)
     * instead of asking them to retype an exact name. `arg` names the
     * argument the chosen option's id fills (`menuItemId`, `categoryId`, …);
     * `appendToItemIds` covers `price_update`'s name→`itemIds` resolution.
     */
    readonly pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ) {
    super('assistant.ambiguous_target');
    this.name = 'AssistantAmbiguousTargetError';
  }
}

/**
 * The card for one ambiguous name.
 *
 * Options are capped at {@link ASSISTANT_CLARIFICATION_MAX_OPTIONS}: a name
 * matching forty rows is still one question with a handful of readable
 * choices, and printing all forty would be a worse answer than asking again.
 * The first matches win because the resolver walks menus in the owner's own
 * order.
 */
export function buildClarification(
  matches: readonly AssistantClarificationOption[],
  question: string,
  now: Date = new Date(),
): AssistantClarification {
  return {
    id: randomUUID(),
    question,
    options: matches
      .slice(0, ASSISTANT_CLARIFICATION_MAX_OPTIONS)
      .map((match) => ({
        id: match.id,
        label: match.label,
        ...(match.hint ? { hint: match.hint } : {}),
      })),
    expiresAt: new Date(
      now.getTime() + ASSISTANT_CLARIFICATION_TTL_MS,
    ).toISOString(),
  };
}
