"use client";
import Modal from "@/components/Modal";
import { AddItemForm } from "@/features/menu/forms/AddItemForm";
import { EditItemForm } from "@/features/menu/forms/EditItemForm";
import type { TranslationEntry } from "@/features/menu/languages";
import type { DraftItemValues, ItemRow } from "@/features/menu/editor-draft";
import type { RecipePayload } from "@/features/inventory/recipe-draft";
import type {
  cerateItemValues,
  updateItemValues,
} from "@/features/menu/schemas";

type ItemFormValues =
  | (cerateItemValues & { recipe?: RecipePayload })
  | updateItemValues;

interface AddEditItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  categoryId?: string;
  /**
   * `id` is optional because a draft row the owner just added has none yet —
   * such a row is edited through the same modal but is still, underneath, a
   * create: it has never reached the server.
   */
  defaultValue?: ItemRow;
  /**
   * Hand the validated values to the draft instead of letting the form send
   * them. The draft editor opens this same modal to collect a row's values;
   * with no `onSubmit` the form saves itself, which is what the creation wizard
   * wants.
   */
  onSubmit?: (values: DraftItemValues) => void | Promise<void>;
}

export default function AddEditItemModal({
  isOpen,
  onClose,
  categoryId,
  defaultValue,
  onSubmit,
}: AddEditItemModalProps) {
  // An update leaves every field but the id optional on the wire, so the
  // handler takes the union of both forms' zod-inferred values and fills in
  // what the draft needs. `image` may arrive as the current path string (an
  // unchanged edit) or as a new `File` (a replacement) — both are draft
  // values, and a path is sent back verbatim to mean "keep".
  const handleSubmit = (values: ItemFormValues) =>
    onSubmit?.({
      name: values.name ?? "",
      description: values.description ?? "",
      price: values.price ?? 0,
      available: values.available ?? true,
      image: values.image,
      translations: (values.translations ?? []) as TranslationEntry[],
      // Present only on the create form; an existing row's recipe is edited
      // from its own row button.
      ...("recipe" in values && values.recipe
        ? { recipe: values.recipe }
        : {}),
    });

  // Which form this is depends on what the caller knows, not on the modal: the
  // wizard adds against a stored category and edits a stored item, while the
  // draft editor adds against an unsaved category and edits an unsaved item —
  // which is still a create underneath.
  const isCreate = onSubmit ? !defaultValue?.id : Boolean(categoryId);
  const itemId = defaultValue?.id;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isCreate ? "افزودن آیتم جدید" : "ویرایش آیتم"}
      maxWidth="max-w-lg"
      mobileSheet
    >
      {isCreate ? (
        <AddItemForm
          onClose={() => {
            onClose();
          }}
          categoryId={categoryId ?? ""}
          defaultRecipe={defaultValue?.recipe}
          onSubmit={onSubmit ? handleSubmit : undefined}
        />
      ) : (
        itemId && defaultValue && (
          <EditItemForm
            onClose={() => {
              onClose();
            }}
            defaultValue={{
              id: itemId,
              name: defaultValue.name,
              description: defaultValue.description,
              price: defaultValue.price,
              available: defaultValue.available,
              // A row whose image is a not-yet-sent `File` has no path to hand the form;
              // the draft still holds the file, and the row's own thumbnail is
              // what shows it.
              image:
                typeof defaultValue.image === "string"
                  ? defaultValue.image
                  : "",
              translations: defaultValue.translations,
            }}
            onSubmit={onSubmit ? handleSubmit : undefined}
          />
        )
      )}
    </Modal>
  );
}
