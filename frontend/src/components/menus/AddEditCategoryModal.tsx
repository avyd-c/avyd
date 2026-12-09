"use client";
import Modal from "@/components/Modal";
import { AddCategoryForm } from "@/features/menu/forms/AddCategoryForm";
import { EditCategoryForm } from "@/features/menu/forms/EditCategoryForm";
import type { TranslationEntry } from "@/features/menu/languages";
import type { DraftCategoryValues } from "@/features/menu/editor-draft";
import type {
  cerateCategoryValues,
  updateCategoryValues,
} from "@/features/menu/schemas";

interface AddEditCategoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  menuId: string;
  defaultValue?: {
    categoryId: string;
    name: string;
    image: string;
    translations?: TranslationEntry[];
  };
  /**
   * Hand the validated values to the draft instead of letting the form send
   * them. The draft editor opens this same modal to collect a row's values;
   * with no `onSave` the form saves itself, which is what the creation wizard
   * wants.
   */
  onSave?: (values: DraftCategoryValues) => void | Promise<void>;
}

export default function AddEditCategoryModal({
  isOpen,
  onClose,
  menuId,
  defaultValue,
  onSave,
}: AddEditCategoryModalProps) {
  // Both forms hand back their own zod-inferred values — the union is the
  // loosest shape the two share. `menuId` / `categoryId` are the form's own
  // bookkeeping (the draft keys rows itself) and an update's `name` is
  // optional on the wire while a create's is not, so both are filled in here.
  const handleSave = (values: cerateCategoryValues | updateCategoryValues) =>
    onSave?.({
      name: values.name ?? "",
      image: values.image,
      translations: (values.translations ?? []) as TranslationEntry[],
    });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={defaultValue ? "ویرایش دسته" : "افزودن دسته جدید"}
      maxWidth="max-w-md"
      mobileSheet
    >
      {defaultValue ? (
        <EditCategoryForm
          onClose={onClose}
          defaultValue={defaultValue}
          onSubmit={onSave ? handleSave : undefined}
        />
      ) : (
        <AddCategoryForm
          onClose={onClose}
          menuId={menuId}
          onSubmit={onSave ? handleSave : undefined}
        />
      )}
    </Modal>
  );
}
