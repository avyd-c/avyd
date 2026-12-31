import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/**
 * Bounds for one assistant turn.
 *
 * Exported because the bound is part of the wire: the frontend's zod schema and
 * the tool registry both read the same numbers instead of restating them.
 */
export const ASSISTANT_PROMPT_MAX_LENGTH = 2000;
export const ASSISTANT_HISTORY_MAX_TURNS = 20;
export const ASSISTANT_HISTORY_TEXT_MAX_LENGTH = 4000;

/**
 * Who said a turn — mirrors `AssistantRole` in
 * `frontend/src/features/assistant/types.ts`.
 */
export const ASSISTANT_ROLES = ['user', 'assistant'] as const;
export type AssistantRole = (typeof ASSISTANT_ROLES)[number];

/**
 * One turn of the conversation the client replays on every request.
 *
 * `text` rather than the OpenAI `content` so the store's `AssistantMessage`
 * maps onto the wire with a `pick` and no rename. The service turns each entry
 * into `{ role, content: text }` when it builds the upstream message array.
 */
export class AssistantHistoryEntryDto {
  @IsIn([...ASSISTANT_ROLES])
  role: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(ASSISTANT_HISTORY_TEXT_MAX_LENGTH)
  text: string;
}

/**
 * `POST /assistant/message` — one question, one reply.
 *
 * ## Conversations
 *
 * A conversation is a stored thread, not a change to the history contract: the
 * owner may still send `history` (newest-last, capped at
 * `ASSISTANT_HISTORY_MAX_TURNS`, and the service keeps the tail if a client
 * ignores the cap), and `role: 'assistant'` entries remain the assistant's own
 * prose — never send the report or action payload back in `history`.
 * `conversationId` only says which stored thread this turn is appended to:
 * omit it and the service opens a new one and returns its id on the reply.
 *
 * `history: null` passes `@IsOptional()`, so the service must read it as
 * `dto.history ?? []` rather than iterating `dto.history` directly.
 */
/**
 * The owner's pick on a clarification card (سند §۵).
 *
 * `id` names the clarification turn, `optionId` the resolved row's UUID the
 * card offered. The service re-validates both against the stored pending
 * intent — expiry, membership and ownership — and resumes the interrupted
 * tool call; a stale or foreign pick is a 400, never a guess.
 */
export class AssistantClarificationSelectionDto {
  @IsUUID('all')
  id: string;

  @IsUUID('all')
  optionId: string;
}

export class MessageAssistantDto {
  /** The owner's question, in their own words. Trimmed before validation. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(ASSISTANT_PROMPT_MAX_LENGTH)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  prompt: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ASSISTANT_HISTORY_MAX_TURNS)
  @ValidateNested({ each: true })
  @Type(() => AssistantHistoryEntryDto)
  history?: AssistantHistoryEntryDto[];

  /**
   * The stored conversation this turn joins.
   *
   * Absent means "start one", and the id comes back on the reply. Present means
   * "append to this one", and it is ownership-checked in the service: a
   * conversation belonging to somebody else is a 404
   * (`assistant.conversation_not_found`), never a 403.
   */
  @IsOptional()
  @IsString()
  @IsUUID('all')
  conversationId?: string;

  /**
   * A clarification pick to resume (see {@link AssistantClarificationSelectionDto}).
   * The prompt still carries the owner's words for the transcript; the pick,
   * not the prose, decides which row the interrupted call continues with.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => AssistantClarificationSelectionDto)
  clarification?: AssistantClarificationSelectionDto;
}
