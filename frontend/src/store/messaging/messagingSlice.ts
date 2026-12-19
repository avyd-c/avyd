import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { MessageType } from "@/features/messaging/schemas";
import {
  createMessage,
  deleteMessage,
  getMessage,
  getMessages,
  getUnreadCount,
  updateMessage,
} from "./action";

export interface MessagingState {
  items: MessageType[];
  total: number;
  page: number;
  limit: number;
  current: MessageType | null;
  unreadTotal: number;
  /** When the unread count last came back; `null` before the first answer. */
  unreadFetchedAt: number | null;
  /** One `getUnreadCount` request is in flight: mount points must not repeat it. */
  unreadPending: boolean;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: MessagingState = {
  items: [],
  total: 0,
  page: 1,
  limit: 20,
  current: null,
  unreadTotal: 0,
  unreadFetchedAt: null,
  unreadPending: false,
  pending: false,
  error: null,
};

function setPending(state: MessagingState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: MessagingState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: MessagingState) {
  state.pending = false;
  state.error = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number; page: number; limit: number } })
    ?.meta;

const messagingSlice = createSlice({
  name: "messaging",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
    },
  },
  extraReducers(builder) {
    const all = [
      createMessage,
      deleteMessage,
      getMessage,
      getMessages,
      updateMessage,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error),
      );
    }

    // The unread count carries its own in-flight flag: the header, the tab bar
    // and «بیشتر» mount together, and only the first dispatch may leave.
    builder.addCase(getUnreadCount.pending, (state) => {
      setPending(state);
      state.unreadPending = true;
    });
    builder.addCase(getUnreadCount.rejected, (state, action) => {
      setRejected(state, action.error);
      state.unreadPending = false;
    });

    builder.addCase(getMessages.fulfilled, (state, action) => {
      setDone(state);
      // `GET /messages/` answers `data: Message[]` plus pagination `meta`.
      const data = dataOf<MessageType[]>(action.payload);
      const meta = metaOf(action.payload);
      state.items = data ?? [];
      state.total = meta?.total ?? 0;
      state.page = meta?.page ?? 1;
      state.limit = meta?.limit ?? 20;
    });

    builder.addCase(getUnreadCount.fulfilled, (state, action) => {
      setDone(state);
      state.unreadPending = false;
      // Stamped here so the next mount points reuse this answer for a TTL
      // window instead of re-hitting `GET /messages/`.
      state.unreadFetchedAt = Date.now();
      const meta = metaOf(action.payload);
      state.unreadTotal = meta?.total ?? 0;
    });

    builder.addCase(getMessage.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<MessageType>(action.payload);
    });

    builder.addCase(createMessage.fulfilled, (state) => {
      setDone(state);
    });

    builder.addCase(updateMessage.fulfilled, (state, action) => {
      setDone(state);
      const updated = dataOf<MessageType>(action.payload);
      if (updated) {
        state.current = updated;
        state.items = state.items.map((m) =>
          m.id === updated.id ? updated : m,
        );
        if (updated.isRead) {
          state.unreadTotal = Math.max(0, state.unreadTotal - 1);
        }
      }
    });

    builder.addCase(deleteMessage.fulfilled, (state, action) => {
      setDone(state);
      const removed = dataOf<{ id: string }>(action.payload);
      if (removed?.id) {
        const wasUnread = state.items.find((m) => m.id === removed.id)?.isRead === false;
        state.items = state.items.filter((m) => m.id !== removed.id);
        if (wasUnread) {
          state.unreadTotal = Math.max(0, state.unreadTotal - 1);
        }
        if (state.current?.id === removed.id) {
          state.current = null;
        }
      }
    });
  },
});

export const { clearCurrent } = messagingSlice.actions;
export default messagingSlice.reducer;
