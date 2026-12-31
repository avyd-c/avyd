import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import type {
  AssistantMessage,
  AssistantReply,
} from "@/features/assistant/types";
import {
  ASSISTANT_NOT_ACTIVE_MESSAGE,
  ASSISTANT_NO_REPLY_MESSAGE,
  classifyAssistantFailure,
  isAssistantDemoEnabled,
} from "@/features/assistant/demo";
import {
  ASSISTANT_CONVERSATIONS_PAGE_SIZE,
  ASSISTANT_HISTORY_MAX_TURNS,
  ASSISTANT_HISTORY_TEXT_MAX_LENGTH,
  buildExecuteBody,
  type AssistantConversationEnvelope,
  type AssistantConversationListEnvelope,
  type AssistantHistoryTurn,
  type DeleteAssistantConversationEnvelope,
  type ExecuteAssistantEnvelope,
  type ExecuteAssistantRequest,
  type MessageAssistantEnvelope,
} from "@/features/assistant/wire";
import type { AppDispatch, RootState } from "@/store";
import { ErrorResponse, handleError } from "../handleError";

/** Debounced "thinking" delay for the opt-in offline engine only. */
const THINKING_DELAY = 650;

/**
 * The demo engine is imported dynamically, and only on the demo branch. A
 * default build (`NEXT_PUBLIC_ASSISTANT_DEMO` unset/false) never loads this
 * module, so none of its fabricated figures reach the browser (W0-08).
 */
async function demoReply(prompt: string): Promise<AssistantReply> {
  const { buildAssistantReply } = await import("@/features/assistant/engine");
  return { ...buildAssistantReply(prompt), demo: true };
}

/** A locally generated rejection with a clear Persian message and retry UI. */
function assistantFailure(message: string, statusCode: number) {
  return { statusCode, success: false, message, data: null };
}

/**
 * The conversation to replay with the next request.
 *
 * Prose only: a report or a proposed action is rendered for the owner, never
 * sent back, because `history` is a chat transcript and re-sending a proposal
 * would read to the model as a pending instruction. The server keeps the newest
 * turns, so the slice is from the end; it is also capped here, because the DTO
 * is `@ArrayMaxSize(20)` and an over-long array is a 400 rather than a trim.
 */
function buildAssistantHistory(
  messages: AssistantMessage[],
  maxTurns: number = ASSISTANT_HISTORY_MAX_TURNS
): AssistantHistoryTurn[] {
  const turns: AssistantHistoryTurn[] = messages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      role: message.role,
      text: message.text.slice(0, ASSISTANT_HISTORY_TEXT_MAX_LENGTH),
    }));

  return turns.slice(-maxTurns);
}

/** `handleError` dispatches the logout pair, so the thunks need the real store types. */
interface AssistantThunkConfig {
  state: RootState;
  dispatch: AppDispatch;
  rejectValue: unknown;
}

/**
 * A reply plus the conversation it now belongs to.
 *
 * `conversationId` is absent exactly when the local fallback engine answered —
 * that path stores nothing, so there is no id to keep.
 */
export type AskAssistantResult = AssistantReply & {
  conversationId?: string;
};

/**
 * Ask the assistant one question.
 *
 * `POST /assistant/message` with the conversation replayed as `history` and the
 * active conversation id. The id key is omitted while there is none: the server
 * opens a conversation in that case and returns its new id on the reply, which
 * is then stored (see `assistantSlice.ts`). On failure `classifyAssistantFailure`
 * decides: only an opt-in demo build falls back to the offline engine; 503
 * rejects with a clear Persian message; everything else (including 404 and
 * 502/504 in a default build) goes through `handleError` and stays retryable.
 */
/**
 * What one ask carries: either the plain prompt text, or a prompt plus a
 * clarification pick (سند §۵) that resumes the interrupted call server-side.
 */
export type AskAssistantArg =
  | string
  | {
      prompt: string;
      clarification?: { id: string; optionId: string };
    };

/** The user-visible text of an ask, whichever shape it arrived in. */
export function askPromptText(arg: AskAssistantArg): string {
  return typeof arg === "string" ? arg : arg.prompt;
}

export const askAssistant = createAsyncThunk<
  AskAssistantResult,
  AskAssistantArg,
  AssistantThunkConfig
>(
  "assistant/ask",
  async (arg, thunkAPI) => {
    const prompt = askPromptText(arg);
    const pick = typeof arg === "string" ? undefined : arg.clarification;
    const trimmed = prompt.trim();
    // Direct property access (not a computed key) so Next inlines the value at
    // build time: a default build cannot be switched on from the browser.
    const demoEnabled = isAssistantDemoEnabled(
      process.env.NEXT_PUBLIC_ASSISTANT_DEMO
    );
    // `pending` has already pushed this turn's user message before the payload
    // creator runs, so the store already ends with the prompt being asked.
    // `history` is the conversation *before* it — otherwise the model receives
    // the same user turn twice in a row.
    const { messages, activeConversationId } = thunkAPI.getState().assistant;
    const last = messages[messages.length - 1];
    const prior =
      last?.role === "user" && last.text === prompt
        ? messages.slice(0, -1)
        : messages;
    const history = buildAssistantHistory(prior);

    try {
      const response = await api.post<MessageAssistantEnvelope>(
        "/assistant/message",
        {
          prompt: trimmed,
          // Omitted rather than sent empty: the DTO documents `history` as absent
          // on the first turn of a conversation.
          ...(history.length > 0 ? { history } : {}),
          ...(activeConversationId ? { conversationId: activeConversationId } : {}),
          ...(pick ? { clarification: pick } : {}),
        }
      );

      const data = response.data.data;
      if (!data) {
        // A 200 without data is an anomaly, never a licence to show fake
        // figures. A demo build may answer it locally; a default build rejects.
        if (!demoEnabled) {
          return thunkAPI.rejectWithValue(
            assistantFailure(ASSISTANT_NO_REPLY_MESSAGE, 200)
          );
        }
        await new Promise((resolve) => setTimeout(resolve, THINKING_DELAY));
        return demoReply(trimmed);
      }

      const {
        text,
        report,
        action,
        demo,
        conversationId,
        clarification,
        evidence,
        grounding,
        truncated,
      } = data;
      return {
        text,
        ...(report ? { report } : {}),
        ...(action ? { action } : {}),
        ...(demo ? { demo } : {}),
        ...(conversationId ? { conversationId } : {}),
        // Additive #266 fields, passed through only when present: an empty
        // evidence array or a `false` flag must not widen the stored message.
        ...(clarification ? { clarification } : {}),
        ...(evidence && evidence.length > 0 ? { evidence } : {}),
        ...(grounding ? { grounding } : {}),
        ...(truncated ? { truncated } : {}),
      };
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      const kind = classifyAssistantFailure(status, demoEnabled);

      if (kind === "not-active") {
        // The backend is reachable but the assistant is not configured. Never
        // disguise that as a demo answer; reject with a clear message so the
        // bubble keeps its retry button.
        return thunkAPI.rejectWithValue(
          assistantFailure(ASSISTANT_NOT_ACTIVE_MESSAGE, 503)
        );
      }
      if (kind === "demo") {
        await new Promise((resolve) => setTimeout(resolve, THINKING_DELAY));
        return demoReply(trimmed);
      }

      return handleError(error as ErrorResponse, thunkAPI);
    }
  }
);

/**
 * What the owner approved. `confirmation` and `conversationId` are not part of
 * it on purpose — the thunk adds both, so no caller can execute a proposal
 * without going through this seam. `risk` is client-only: it decides whether a
 * confirmation phrase may be echoed and never enters the request body.
 */
export type ExecuteAssistantArg = Omit<
  ExecuteAssistantRequest,
  "confirmation" | "conversationId"
> & { risk: 1 | 2 | 3 };

/**
 * Run one confirmed tool: `POST /assistant/execute`.
 *
 * No local fallback here — the offline engine drafts previews, it has no write
 * path — so a failure is a real failure. The action card keeps the proposal as
 * `failed` and offers a retry with the same `actionId`; the server treats a
 * second call as a replay, not a second write.
 */
export const executeAssistant = createAsyncThunk<
  ExecuteAssistantEnvelope,
  ExecuteAssistantArg,
  AssistantThunkConfig
>(
  "assistant/execute",
  async ({ tool, args, actionId, confirmationText, risk }, thunkAPI) => {
    const { activeConversationId } = thunkAPI.getState().assistant;

    try {
      const response = await api.post<ExecuteAssistantEnvelope>(
        "/assistant/execute",
        buildExecuteBody({
          tool,
          args,
          actionId,
          ...(confirmationText ? { confirmationText } : {}),
          risk,
          ...(activeConversationId
            ? { conversationId: activeConversationId }
            : {}),
        })
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  }
);

// -------------------------------------------------------------- conversations

/**
 * `GET /assistant/conversations` — the newest page of conversations for the
 * picker. The picker shows them as a list rather than a paginated table, so
 * this asks for one page and there is nothing to page through.
 */
export const loadAssistantConversations = createAsyncThunk<
  AssistantConversationListEnvelope,
  void,
  AssistantThunkConfig
>(
  "assistant/loadConversations",
  async (_: void, thunkAPI) => {
    try {
      const response = await api.get<AssistantConversationListEnvelope>(
        "/assistant/conversations",
        { params: { page: 1, limit: ASSISTANT_CONVERSATIONS_PAGE_SIZE } }
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  }
);

/**
 * `POST /assistant/conversations` — open an empty conversation and make it the
 * active one. The route reads no body, so nothing is sent.
 */
export const startAssistantConversation = createAsyncThunk<
  AssistantConversationEnvelope,
  void,
  AssistantThunkConfig
>(
  "assistant/startConversation",
  async (_: void, thunkAPI) => {
    try {
      const response = await api.post<AssistantConversationEnvelope>(
        "/assistant/conversations"
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  }
);

/** `GET /assistant/conversations/:id` — the turns to replay into the chat column. */
export const loadAssistantConversation = createAsyncThunk<
  AssistantConversationEnvelope,
  string,
  AssistantThunkConfig
>(
  "assistant/loadConversation",
  async (id, thunkAPI) => {
    try {
      const response = await api.get<AssistantConversationEnvelope>(
        `/assistant/conversations/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  }
);

/** `DELETE /assistant/conversations/:id` — a foreign conversation is a 404, never a 403. */
export const deleteAssistantConversation = createAsyncThunk<
  DeleteAssistantConversationEnvelope,
  string,
  AssistantThunkConfig
>(
  "assistant/deleteConversation",
  async (id, thunkAPI) => {
    try {
      const response = await api.delete<DeleteAssistantConversationEnvelope>(
        `/assistant/conversations/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  }
);