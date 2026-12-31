"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/Button";
import { cn } from "@/libs/utils";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { formatRelativeFor } from "@/features/order/constants";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteAssistantConversation,
  loadAssistantConversation,
  loadAssistantConversations,
  startAssistantConversation,
} from "@/store/assistant/action";
import { conversationSelected } from "@/store/assistant/assistantSlice";
import ConfirmDialog from "@/components/ConfirmDialog";

/**
 * The conversation picker, as the content of an independent sheet (§2).
 *
 * History used to expand inline above the chat and push the transcript
 * around; now the chat owns the screen and «گفتگوها» opens this sheet over
 * it. Opening or closing it touches neither the messages nor the draft —
 * both live in the page/slice, not here. «گفتگوی جدید» is always visible
 * at the top, and the list refetches on mount so titles and counts are
 * never read off a stale page.
 *
 * Deleting asks with the conversation's own name in the confirmation, and
 * the row's delete button is a quiet icon — the red was reserved for the
 * confirm itself. There is no undo: the backend has no restore route.
 */
export default function AssistantConversationList({
  onClose,
}: {
  /** Close the sheet after a pick (the page also closes it via Modal). */
  onClose?: () => void;
}) {
  const dispatch = useAppDispatch();
  const {
    conversations,
    activeConversationId,
    conversationsPending,
    loadingConversation,
  } = useAppSelector((state) => state.assistant);

  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    dispatch(loadAssistantConversations());
  }, [dispatch]);

  const openConversation = useCallback(
    async (id: string) => {
      if (id === activeConversationId) {
        onClose?.();
        return;
      }

      try {
        const res = await dispatch(loadAssistantConversation(id)).unwrap();
        // The thunk owns the flags; the reducer owns the transcript, so the
        // stored turns are narrowed to messages in exactly one place.
        if (res.data) {
          dispatch(
            conversationSelected({ id: res.data.id, turns: res.data.messages })
          );
        }
        onClose?.();
      } catch (err) {
        notifyError(err, "گفتگو بارگذاری نشد.");
      }
    },
    [dispatch, activeConversationId, onClose]
  );

  const newConversation = async () => {
    try {
      await dispatch(startAssistantConversation()).unwrap();
      onClose?.();
    } catch (err) {
      notifyError(err, "گفتگوی جدید ساخته نشد.");
    }
  };

  const pendingDeleteTitle =
    conversations.find((conversation) => conversation.id === pendingDelete)
      ?.title ?? "این گفتگو";

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const id = pendingDelete;

    try {
      const res = await dispatch(deleteAssistantConversation(id)).unwrap();
      notifySuccess(res.message, "گفتگو حذف شد.");
    } catch (err) {
      notifyError(err, "گفتگو حذف نشد.");
    } finally {
      setPendingDelete(null);
    }
  };

  const busy = conversationsPending || loadingConversation;

  return (
    <div>
      <Button
        type="button"
        variant="default"
        size="md"
        onClick={newConversation}
        disabled={busy || loadingConversation}
        className="w-full min-h-11"
      >
        {conversationsPending ? (
          <Loader2 size={18} className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Plus size={18} />
        )}
        گفتگوی جدید
      </Button>

      <div className="mt-3">
        {loadingConversation ? (
          <p className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400 py-2">
            <Loader2 size={18} className="animate-spin motion-reduce:animate-none" />
            در حال باز کردن گفتگو...
          </p>
        ) : conversations.length === 0 ? (
          <p className="text-sm text-stone-500 dark:text-stone-400 py-2">
            هنوز گفتگویی ذخیره نشده است. اولین پیام خود را بفرستید تا گفتگو ساخته شود.
          </p>
        ) : (
          <ul className="space-y-1">
            {conversations.map((conversation) => {
              const active = conversation.id === activeConversationId;

              return (
                <li key={conversation.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openConversation(conversation.id)}
                    disabled={busy}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex-1 min-w-0 min-h-11 flex items-center gap-2 rounded-lg border p-2 text-right transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed",
                      active
                        ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10 text-ember-700 dark:text-ember-100"
                        : "border-transparent hover:bg-stone-100 dark:hover:bg-white/5"
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-stone-900 dark:text-stone-100">
                        {conversation.title}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-stone-500 dark:text-stone-400">
                        <span>{formatRelativeFor("fa", conversation.updatedAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {formatNumber(conversation.messageCount)} پیام
                        </span>
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingDelete(conversation.id)}
                    disabled={busy}
                    aria-label={`حذف گفتگو ${conversation.title}`}
                    title="حذف گفتگو"
                    className="shrink-0 w-11 h-11 grid place-items-center rounded-lg text-stone-500 dark:text-stone-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 size={18} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="حذف گفتگو"
        description={`«${pendingDeleteTitle}» برای همیشه حذف می‌شود و پیام‌هایش دیگر قابل بازیابی نیست.`}
        confirmText="حذف گفتگو"
        cancelText="انصراف"
        pending={conversationsPending}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
