import { createSlice, SerializedError } from "@reduxjs/toolkit";
import {
  bulkDeleteMedia,
  deleteMedia,
  getMediaList,
  getMediaStats,
  uploadMedia,
} from "./action";
import {
  normalizeMediaStats,
  removeMediaItem,
  type MediaStats,
} from "@/features/media/library";

export type MediaView = {
  id: string;
  owner: string;
  filename: string;
  mimetype: string;
  size: number;
  width: number;
  height: number;
  folder: string | null;
  tags: string[];
  path: string;
  createdAt?: string;
  updatedAt?: string;
};

export interface MediaState {
  items: MediaView[];
  total: number;
  /** Whole-library aggregate (`GET /media/stats`) — null until it lands. */
  stats: MediaStats | null;
  pending: boolean;
  /** Upload in flight. Separate from `pending` so an upload never flips the
   * list spinner while the owner keeps paging. */
  uploadPending: boolean;
  error: SerializedError | null;
}

const initialState: MediaState = {
  items: [],
  total: 0,
  stats: null,
  pending: false,
  uploadPending: false,
  error: null,
};

function setPending(state: MediaState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: MediaState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: MediaState) {
  state.pending = false;
  state.error = null;
}

const dataOf = (payload: unknown) =>
  (payload as { data?: unknown })?.data as never;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number } })?.meta;

const mediaSlice = createSlice({
  name: "media",
  initialState,
  reducers: {},
  extraReducers(builder) {
    for (const thunk of [getMediaList, deleteMedia, bulkDeleteMedia]) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error)
      );
    }

    builder.addCase(getMediaList.fulfilled, (state, action) => {
      setDone(state);
      const data = dataOf(action.payload) as MediaView[];
      const meta = metaOf(action.payload);
      state.items = data ?? [];
      state.total = meta?.total ?? 0;
    });

    builder.addCase(deleteMedia.fulfilled, (state, action) => {
      setDone(state);
      const removed = removeMediaItem(
        state.items,
        state.total,
        action.meta.arg
      );
      state.items = removed.items;
      state.total = removed.total;
    });

    // The page refetches list + stats after an all-or-nothing bulk delete, so
    // the only reducer work is dropping the shared spinner. The selection is
    // component state and is cleared by the caller.
    builder.addCase(bulkDeleteMedia.fulfilled, (state) => {
      setDone(state);
    });

    builder.addCase(uploadMedia.pending, (state) => {
      state.uploadPending = true;
      state.error = null;
    });
    builder.addCase(uploadMedia.fulfilled, (state) => {
      state.uploadPending = false;
      state.error = null;
    });
    builder.addCase(uploadMedia.rejected, (state, action) => {
      state.uploadPending = false;
      state.error = action.error;
    });

    // The stats endpoint may 404 until the backend lands it: a rejection only
    // drops the spinner and keeps the previous stats (possibly null), so the
    // page falls back to the current page's bytes instead of crashing.
    builder.addCase(getMediaStats.pending, setPending);
    builder.addCase(getMediaStats.fulfilled, (state, action) => {
      setDone(state);
      const stats = normalizeMediaStats(dataOf(action.payload));
      if (stats) state.stats = stats;
    });
    builder.addCase(getMediaStats.rejected, (state) => {
      state.pending = false;
    });
  },
});

export default mediaSlice.reducer;
