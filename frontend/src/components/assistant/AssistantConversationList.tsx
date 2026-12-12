"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquare,
  Plus,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/Badge";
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
 * The conversation picker.
 *
 * The transcript is the server's, so it is a resource rather than local state:
 * every row here is a `GET /assistant/conversations/:id` away, and the one on
 * screen is the row marked active. It sits above the chat column instead of
 * beside it — the dashboard already has a vertical menu (the sidebar) and a
 * second one is the layout that breaks at 300px — and collapses to a single
 * header line so a phone still has room for the conversation.
 *
 * Relative times are Persian because the dashboard is: `formatRelativeFor` is
 * the language-aware twin of `formatFaRelative`, called with `"fa"`.
 */
export default function AssistantConversationList() {
  const dispatch = useAppDispatch();
  const {
    conversations,
    activeConversationId,
    conversationsPending,
    loadingConversation,
  } = useAppSelector((state) => state.assistant);

  const [open, setOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  // On mount, and again whenever the server hands back a different conversation
  // — which includes the very first turn of a session, because that turn is
  // what makes the server open one. Opening the picker refetches as well, so
  // `updatedAt` and `messageCount` are never read off a stale list.
  useEffect(() => {
    dispatch(loadAssistantConversations());
  }, [dispatch, activeConversationId]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) dispatch(loadAssistantConversations());
  };

  const openConversation = useCallback(
    async (id: string) => {
      if (id === activeConversationId) return;

      try {
        const res = await dispatch(loadAssistantConversation(id)).unwrap();
        // The thunk owns the flags; the reducer owns the transcript, so the
        // stored turns are narrowed to messages in exactly one place.
        if (res.data) {
          dispatch(
            conversationSelected({ id: res.data.id, turns: res.data.messages })
          );
        }
        setOpen(false);
      } catch (err) {
        notifyError(err, "گفتگو بارگذاری نشد.");
      }
    },
    [dispatch, activeConversationId]
  );

  const newConversation = async () => {
    try {
      await dispatch(startAssistantConversation()).unwrap();
      setOpen(false);
    } catch (err) {
      notifyError(err, "گفتگوی جدید ساخته نشد.");
    }
  };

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
    <section className="shrink-0 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-2.5 @md:p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-semibold text-stone-900 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none cursor-pointer"
        >
          <MessageSquare size={16} className="text-ember-600 dark:text-ember-200 shrink-0" />
          <span className="truncate">گفتگوها</span>
          {conversations.length > 0 && (
            <Badge tone="neutral" className="shrink-0">
              {formatNumber(conversations.length)}
            </Badge>
          )}
          {open ? (
            <ChevronUp size={18} className="text-stone-400 dark:text-stone-500 shrink-0" />
          ) : (
            <ChevronDown size={18} className="text-stone-400 dark:text-stone-500 shrink-0" />
          )}
        </button>

        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={newConversation}
          disabled={busy}
          className="ms-auto"
        >
          {conversationsPending ? (
            <Loader2 size={18} className="animate-spin motion-reduce:animate-none" />
          ) : (
            <Plus size={18} />
          )}
          گفتگوی جدید
        </Button>
      </div>

      {open && (
        <div className="mt-2">
          {loadingConversation ? (
            <p className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 py-2">
              <Loader2 size={18} className="animate-spin motion-reduce:animate-none" />
              در حال باز کردن گفتگو...
            </p>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-stone-500 dark:text-stone-400 py-2">
              هنوز گفتگویی ذخیره نشده است. اولین پیام خود را بفرستید تا گفتگو ساخته شود.
            </p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto">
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
                        "flex-1 min-w-0 flex items-center gap-2 rounded-lg border p-1.5 text-right transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed",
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
                      className="shrink-0 w-8 h-8 grid place-items-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="حذف گفتگو"
        description="این گفتگو برای همیشه حذف می‌شود و پیام‌هایش دیگر قابل بازیابی نیست."
        confirmText="حذف"
        cancelText="انصراف"
        pending={conversationsPending}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
