import { ReactNode } from "react";
import Modal from "@/components/Modal";
import {
  confirmLabel,
  confirmToneClasses,
  type ConfirmTone,
} from "@/components/confirm-dialog";

interface ConfirmDialogProps {
  isOpen: boolean;
  title?: string;
  description?: string | ReactNode;
  confirmText?: string;
  cancelText?: string;
  /**
   * The confirmed action is in flight: both buttons lock and the confirm
   * label switches to «در حال انجام...» so a second click cannot resend it.
   */
  pending?: boolean;
  /** Extra lock for callers that already gate the action elsewhere. */
  disabled?: boolean;
  /**
   * Locks only the confirm button, for dialogs whose confirmation depends on
   * an inner field (e.g. a required deactivation reason). Cancel stays usable
   * so the operator can always back out.
   */
  confirmDisabled?: boolean;
  /**
   * `destructive` (default) paints the confirm button red for deletes and
   * irreversible actions; `default` keeps the brand tone for normal
   * confirmations.
   */
  tone?: ConfirmTone;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * DS v4 confirm dialog — reuses the Modal shell. Cancel mirrors the Button
 * outline variant; confirm renders destructive (red) or default (Ember) from
 * `tone`, and locks both buttons while `pending`. A pending dialog also
 * ignores Escape, the overlay and the close button, so the in-flight request
 * cannot be abandoned by accident.
 */
export default function ConfirmDialog({
  isOpen,
  title = "آیا مطمئن هستید؟",
  description = "این عملیات غیرقابل بازگشت است.",
  confirmText = "تایید",
  cancelText = "لغو",
  pending = false,
  disabled = false,
  confirmDisabled = false,
  tone = "destructive",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const locked = pending || disabled;
  const confirmLocked = locked || confirmDisabled;
  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      canClose={!pending}
      title={title}
      maxWidth="max-w-md"
    >
      <div className="text-sm text-stone-600 dark:text-stone-300 mb-6">
        {description}
      </div>
      <div className="flex justify-end gap-3 flex-wrap">
        <button
          type="button"
          onClick={onCancel}
          disabled={locked}
          className="px-4 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirmLocked) return;
            onConfirm();
          }}
          disabled={confirmLocked}
          aria-busy={pending ? "true" : undefined}
          className={`px-4 py-2 rounded-xl transition motion-reduce:transition-none text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${confirmToneClasses(tone)}`}
        >
          {confirmLabel(confirmText, pending)}
        </button>
      </div>
    </Modal>
  );
}
