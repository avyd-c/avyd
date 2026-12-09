/**
 * Upload body types for the media thunks (`src/store/media/action.ts`).
 *
 * The store depends on features, never the reverse — so the
 * `media/uploadMedia` thunk takes its body shape from here.
 */
export interface UploadMediaInput {
  file: File;
  folder?: string;
  tags?: string[];
}

// Use as: createAsyncThunk("media/uploadMedia", async (body: UploadMediaInput, ThunkAPI) => …)
export type UploadMediaValues = UploadMediaInput;
