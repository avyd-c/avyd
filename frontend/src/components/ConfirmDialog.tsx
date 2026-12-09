// components/common/ConfirmDialog.tsx
"use client";

import { ReactNode } from "react";
import Modal from "@/components/Modal";

interface ConfirmDialogProps {
  isOpen: boolean;
  title?: string;
  description?: string | ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  isOpen,
  title = "آیا مطمئن هستید؟",
  description = "این عملیات غیرقابل بازگشت است.",
  confirmText = "تایید",
  cancelText = "لغو",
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
          className="px-4 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none text-sm cursor-pointer"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white transition motion-reduce:transition-none text-sm cursor-pointer"
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
}
