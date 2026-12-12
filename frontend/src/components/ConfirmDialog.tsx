// components/common/ConfirmDialog.tsx
"use client";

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
  /**
   * `destructive` (default) paints the confirm button red for deletes and
   * irreversible actions; `default` keeps the brand tone for normal
   * confirmations (e.g. logging a sale consumption).
   */
  tone?: ConfirmTone;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  isOpen,
  title = "آیا مطمئن هستید؟",
  description = "این عملیات غیرقابل بازگشت است.",
  confirmText = "تایید",
  cancelText = "لغو",
  pending = false,
  tone = "destructive",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="text-sm text-stone-600 dark:text-stone-300 mb-6">
        {description}
      </div>
      <div className="flex justify-end gap-3 flex-wrap">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="px-4 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => {
            if (pending) return;
            onConfirm();
          }}
          disabled={pending}
          aria-busy={pending ? "true" : undefined}
          className={`px-4 py-2 rounded-xl transition motion-reduce:transition-none text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${confirmToneClasses(tone)}`}
        >
          {confirmLabel(confirmText, pending)}
        </button>
      </div>
    </Modal>
  );
}
