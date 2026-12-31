import { createSlice, PayloadAction, SerializedError } from "@reduxjs/toolkit";
import { initialAssistantMessages } from "@/features/assistant/demo";
import { turnsToMessages } from "@/features/assistant/conversation-draft";
import { getApiMessage } from "@/libs/api-errors";
import type {
  AssistantConversationSummary,
  AssistantMessage,
} from "@/features/assistant/types";
import type { AssistantTurnResponse } from "@/features/assistant/wire";
import {
  askAssistant,
  askPromptText,
  deleteAssistantConversation,
  loadAssistantConversation,
  loadAssistantConversations,
  startAssistantConversation,
} from "./action";

/**
 * The conversation lives here and nowhere else. `executeAssistant` is
 * deliberately not in `extraReducers`: this slice has a single `pending` flag
 * shared by its thunks, so wiring the second one would let a confirmation flip
 * the composer's "thinking" state. The action card owns its own busy state
 * instead and flips this state through the two reducers below.
 *
 * The same split keeps the conversation thunks off `pending` and off `error`:
 * `pending` and `error` are what the composer renders («در حال نوشتن…» /
 * «ارسال پیام انجام نشد»), and a failed conversation list is not a failed
 * message. Those thunks carry `conversationsPending` / `loadingConversation`
 * instead and report their failures through the picker, which knows what to
 * say about them.
 */
export interface AssistantState {
  messages: AssistantMessage[];
  /** Monotonic per-session counter, so ids stay unique without a random source. */
  nextId: number;
  /** `GET /assistant/conversations` — one page, for the picker. */
  conversations: AssistantConversationSummary[];
  /** The conversation the next message is written to; null opens a new one. */
  activeConversationId: string | null;
  conversationsPending: boolean;
  loadingConversation: boolean;
  pending: boolean;
  /**
   * The conversation the in-flight ask was sent from (`null` = it will open
   * one). A late reply attaches only when this still matches the open
   * conversation — switching threads mid-flight must not park the answer
   * (or its error) in the thread the owner is now reading (§4).
   */
  pendingConversationId: string | null;
  error: SerializedError | null;
}

const initialState: AssistantState = {
  // Prose only: no fabricated report and no demo badge on first paint. The
  // greeting text lives in `demo.ts`, so this slice never imports `engine.ts`.
  messages: initialAssistantMessages(),
  nextId: 1,
  conversations: [],
  activeConversationId: null,
  conversationsPending: false,
  loadingConversation: false,
  pending: false,
  pendingConversationId: null,
  error: null,
};

/**
 * Ids come from state rather than a random source, which keeps the reducers
 * pure — the greeting above is therefore also what the server renders.
 */
function takeId(state: AssistantState): string {
  const id = `msg-${state.nextId}`;
  state.nextId += 1;
  return id;
}

function findAction(state: AssistantState, id: string) {
  for (const message of state.messages) {
    if (message.action && message.action.id === id) return message.action;
  }
  return undefined;
}

/**
 * Replaces the transcript with a stored one, in both halves: the messages AND
 * the id counter they were numbered from. Hydrating the messages alone would
 * leave the counter behind the new list, and the very next turn would hand two
 * messages the same key.
 */
function hydrate(
  state: AssistantState,
  payload: { id: string; turns: AssistantTurnResponse[] }
): void {
  const { messages, nextId } = turnsToMessages(payload.turns, state.nextId);
  state.messages = messages;
  state.nextId = nextId;
  state.activeConversationId = payload.id;
}

/** Keeps one conversation at the top of the picker instead of duplicating it. */
function upsertConversation(
  state: AssistantState,
  summary: AssistantConversationSummary
): void {
  const index = state.conversations.findIndex(
    (conversation) => conversation.id === summary.id
  );

  if (index === -1) state.conversations = [summary, ...state.conversations];
  else state.conversations[index] = summary;
}

const assistantSlice = createSlice({
  name: "assistant",
  initialState,
  reducers: {
    actionConfirmed(state, action: PayloadAction<string>) {
      const proposed = findAction(state, action.payload);
      if (proposed) proposed.status = "applied";
    },
    actionDismissed(state, action: PayloadAction<string>) {
      const proposed = findAction(state, action.payload);
      if (proposed) proposed.status = "dismissed";
    },
    /**
     * A transient execute failure is not a decision: the proposal stays on
     * screen with its server `actionId` so the card can retry the same change.
     */
    actionFailed(state, action: PayloadAction<string>) {
      const proposed = findAction(state, action.payload);
      if (proposed) proposed.status = "failed";
    },
    conversationCleared(state) {
      state.messages = [];
      // Detach from the server conversation as well: the next message has to
      // open a new one, or it would land in the conversation the owner just
      // emptied and reappear the next time they load it.
      state.activeConversationId = null;
      state.pending = false;
      state.pendingConversationId = null;
      state.error = null;
    },
    messageRemoved(state, action: PayloadAction<string>) {
      state.messages = state.messages.filter(
        (message) => message.id !== action.payload
      );
    },
    conversationSelected(
      state,
      action: PayloadAction<{ id: string; turns: AssistantTurnResponse[] }>
    ) {
      hydrate(state, action.payload);
    },
  },
  extraReducers(builder) {
    builder.addCase(askAssistant.pending, (state, action) => {
      state.pending = true;
      state.pendingConversationId = state.activeConversationId;
      state.error = null;
      state.messages.push({
        id: takeId(state),
        role: "user",
        text: askPromptText(action.meta.arg),
      });
    });

    builder.addCase(askAssistant.fulfilled, (state, action) => {
      const originConversationId = state.pendingConversationId;
      state.pending = false;
      state.pendingConversationId = null;
      state.error = null;

      // A late reply lands only in the conversation it was asked from. If
      // the owner switched threads (or cleared) mid-flight, the reply
      // belongs to the origin thread — discoverable in the picker — and
      // must not hijack the one now open.
      if (originConversationId !== state.activeConversationId) return;

      // The owner may have cleared the conversation while the assistant was
      // thinking; that reply belongs to a conversation that no longer exists.
      const last = state.messages[state.messages.length - 1];
      if (!last || last.role !== "user" || last.text !== askPromptText(action.meta.arg)) return;

      const {
        text,
        report,
        action: proposed,
        demo,
        conversationId,
        clarification,
        evidence,
        grounding,
        truncated,
      } = action.payload;

      // The server opened a conversation because the request carried no id, so
      // this reply is the first turn of a conversation the picker has not seen
      // yet; `loadAssistantConversations` refreshes it.
      if (conversationId) state.activeConversationId = conversationId;

      state.messages.push({
        id: takeId(state),
        role: "assistant",
        text,
        ...(demo ? { demo: true } : {}),
        ...(report ? { report } : {}),
        // Additive #266 fields: a clarification replaces the report/action of
        // an ambiguous turn, and evidence/grounding/truncation ride along with
        // a data answer so the bubble can explain where its numbers came from.
        ...(clarification ? { clarification } : {}),
        ...(evidence ? { evidence } : {}),
        ...(grounding ? { grounding } : {}),
        ...(truncated ? { truncated } : {}),
        ...(proposed
          ? {
              action: {
                ...proposed,
                // The wire always sends `args`; the offline engine cannot, so
                // the stored action carries an empty object it will never
                // execute with rather than an optional field every reader has
                // to narrow.
                args: proposed.args ?? {},
                id: takeId(state),
                status: "pending" as const,
              },
            }
          : {}),
      });
    });

    builder.addCase(askAssistant.rejected, (state, action) => {
      const originConversationId = state.pendingConversationId;
      state.pending = false;
      state.pendingConversationId = null;
      // The failure belongs to the thread it was asked from; a thread the
      // owner switched to mid-flight shows neither the error nor the
      // failed-turn mark.
      if (originConversationId !== state.activeConversationId) {
        state.error = null;
        return;
      }
      // `rejectWithValue` carries the envelope (or a locally generated one for
      // 503); RTK leaves `action.error.message` empty in that case, so lift the
      // display string into `error` — that is what the footer renders.
      const message = getApiMessage(action.payload, "");
      state.error = message
        ? { ...action.error, message }
        : action.error;

      // Mark the turn that just failed so the bubble can offer a retry. Match on
      // the prompt that was sent; the fallback engine never reaches this branch.
      const prompt = askPromptText(action.meta.arg);
      for (let i = state.messages.length - 1; i >= 0; i--) {
        const message = state.messages[i];
        if (message.role === "user" && message.text === prompt) {
          message.failed = true;
          break;
        }
      }
    });

    // ------------------------------------------------------- conversation list

    builder.addCase(loadAssistantConversations.pending, (state) => {
      state.conversationsPending = true;
    });

    builder.addCase(loadAssistantConversations.fulfilled, (state, action) => {
      state.conversationsPending = false;
      state.conversations = action.payload.data ?? [];
    });

    builder.addCase(loadAssistantConversations.rejected, (state) => {
      state.conversationsPending = false;
    });

    // ------------------------------------------------------- new conversation

    builder.addCase(startAssistantConversation.pending, (state) => {
      state.conversationsPending = true;
    });

    builder.addCase(startAssistantConversation.fulfilled, (
      state,
      action
    ) => {
      state.conversationsPending = false;
      const conversation = action.payload.data;
      if (!conversation) return;

      // A brand-new conversation has no turns yet, so the transcript starts
      // empty (the empty state, not the greeting — the greeting belongs to no
      // conversation and would be stored into this one on the next ask).
      state.messages = [];
      state.activeConversationId = conversation.id;

      upsertConversation(state, {
        id: conversation.id,
        title: conversation.title,
        messageCount: conversation.messageCount,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      });
    });

    builder.addCase(startAssistantConversation.rejected, (state) => {
      state.conversationsPending = false;
    });

    // ------------------------------------------------------ load one of them

    builder.addCase(loadAssistantConversation.pending, (state) => {
      state.loadingConversation = true;
    });

    builder.addCase(loadAssistantConversation.fulfilled, (state, action) => {
      state.loadingConversation = false;
      const conversation = action.payload.data;
      if (conversation) state.activeConversationId = conversation.id;
    });

    builder.addCase(loadAssistantConversation.rejected, (state) => {
      state.loadingConversation = false;
    });

    // --------------------------------------------------------- delete one of them

    builder.addCase(deleteAssistantConversation.pending, (state) => {
      state.conversationsPending = true;
    });

    builder.addCase(deleteAssistantConversation.fulfilled, (state, action) => {
      state.conversationsPending = false;
      const id = action.meta.arg;

      state.conversations = state.conversations.filter(
        (conversation) => conversation.id !== id
      );

      // Deleting what you are reading leaves nothing to read: the chat column
      // drops to the empty state rather than showing a conversation the server
      // no longer has.
      if (state.activeConversationId === id) {
        state.activeConversationId = null;
        state.messages = [];
      }
    });

    builder.addCase(deleteAssistantConversation.rejected, (state) => {
      state.conversationsPending = false;
    });
  },
});

export const {
  actionConfirmed,
  actionDismissed,
  actionFailed,
  conversationCleared,
  conversationSelected,
  messageRemoved,
} = assistantSlice.actions;
export default assistantSlice.reducer;