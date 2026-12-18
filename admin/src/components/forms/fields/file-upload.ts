/**
 * Pure keyboard decision for `FileUploadField`'s dropzone. The dropzone is a
 * `div role="button"`, so a keydown bubbling from anything nested inside it
 * would arrive with the same key but must not open the file picker. Keeping
 * the decision here lets it be tested without a DOM (admin tests are pure
 * helpers/stores only).
 */

/** True only for Enter/Space that originated on the dropzone itself. */
export function shouldOpenFilePicker(
  key: string,
  fromDropzone: boolean,
): boolean {
  return fromDropzone && (key === "Enter" || key === " ");
}
