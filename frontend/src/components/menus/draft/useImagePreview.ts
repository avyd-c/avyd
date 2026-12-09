"use client";
import { useEffect, useState } from "react";
import type { DraftImage } from "@/features/menu/editor-draft";
import { getUploadUrl } from "@/libs/menu-image";

/**
 * A fetchable URL for a draft row's image, or `""` when there is none.
 *
 * A row the server already knows holds its upload path; a row the owner just
 * added holds the `File` they picked, which has no address until the browser
 * mints one. The minted URL is revoked on the next change, so a long editing
 * session does not accumulate one object URL per row per render.
 */
export function useImagePreview(image?: DraftImage): string {
  // A stored path is known on the first render, so the thumbnail is there from
  // the start; the lazy initialiser is what keeps it from popping in a frame
  // later. Only a `File` needs the browser to mint a URL, which is what the
  // effect below is for.
  const [preview, setPreview] = useState(() =>
    typeof image === "string" && image ? getUploadUrl(image) : ""
  );

  useEffect(() => {
    if (typeof image === "string") {
      setPreview(image ? getUploadUrl(image) : "");
      return;
    }
    if (image instanceof File) {
      const objectUrl = URL.createObjectURL(image);
      setPreview(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    setPreview("");
  }, [image]);

  return preview;
}

export default useImagePreview;
