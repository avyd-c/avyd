"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { askAssistant } from "@/store/assistant/action";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import ConfirmDialog from "@/components/ConfirmDialog";
import { conversationCleared, messageRemoved } from "@/store/assistant/assistantSlice";
import AssistantComposer from "@/components/assistant/AssistantComposer";
import AssistantConversationList from "@/components/assistant/AssistantConversationList";
import AssistantMessageItem from "@/components/assistant/AssistantMessageItem";
import type { AssistantMessage } from "@/features/assistant/types";
import { AssistantQuickPrompts } from "@/components/assistant/AssistantToolsSheet";

/** Mirrors the assistant turn it stands in for: packed to the end, bubble first. */
function TypingIndicator() {
  return (
    <div className="flex justify-end gap-2">
      <div className="min-w-0 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 px-3 py-2.5 shadow-sm">
        <div className="flex items-center gap-1">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="h-2 w-2 rounded-full bg-ember-500 animate-pulse motion-reduce:animate-none"
              style={{ animationDelay: `${index * 150}ms` }}
            />
          ))}
        </div>
      </div>
      <span className="hidden @sm:grid shrink-0 w-8 h-8 rounded-xl bg-ember-500 dark:bg-ember-600 text-white place-items-center">
        <Sparkles className="w-5 h-5" />
      </span>
    </div>
  );
}

/** Shown only on an empty conversation: what to ask, in as few words as it takes. */
function EmptyState() {
  return (
    // min-h-full, not h-full: a fixed-height centred box inside a scroll
    // container clips its own top once the content is taller than the column
    // (a short landscape phone).
    <div className="min-h-full flex flex-col items-center justify-center text-center py-4">
      <span className="w-12 h-12 rounded-2xl bg-ember-500 dark:bg-ember-600 text-white grid place-items-center shadow-sm">
        <Sparkles className="w-5 h-5" />
      </span>
      <h2 className="text-base font-bold text-stone-900 dark:text-stone-100 mt-3">
        از دستیار چه می‌خواهی؟
      </h2>
      <p className="text-sm text-stone-500 dark:text-stone-400 mt-2 max-w-sm">
        گزارش بگیر یا بگو چه چیزی باید تغییر کند.
      </p>
    </div>
  );
}

/**
 * The assistant's home. Minimal: the conversation, the composer, and from `lg`
 * the ready-made prompts as a side rail.
 *
 * The transcript is the server's, so the conversation picker sits above the
 * chat column rather than inside it: which conversation you are reading is a
 * property of the page, not of the chat, and putting it in the column's header
 * would push the conversation itself off a short screen.
 */
export default function AssistantPage() {
  const dispatch = useAppDispatch();
  const { messages, pending, error } = useAppSelector(
    (state) => state.assistant
  );
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const aiAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "ai");

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }, [messages.length, pending]);

  const send = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed || pending) return;
    setDraft("");
    dispatch(askAssistant(trimmed));
  };

  /**
   * A clarification chip is a direct answer, not a draft: send it without
   * clearing whatever the owner was typing in the composer. The structured
   * pick (ids) rides along so the server resumes the interrupted call.
   */
  const sendClarification = (pick: {
    text: string;
    clarificationId: string;
    optionId: string;
  }) => {
    const trimmed = pick.text.trim();
    if (!trimmed || pending) return;
    dispatch(
      askAssistant({
        prompt: trimmed,
        ...(pick.clarificationId && pick.optionId
          ? {
              clarification: {
                id: pick.clarificationId,
                optionId: pick.optionId,
              },
            }
          : {}),
      })
    );
  };

  /** Picking a prompt fills the composer — the owner can reword it before sending. */
  const pickPrompt = (prompt: string) => {
    setDraft(prompt);
  };

  /** Resend a turn that failed to land, replacing the failed bubble. */
  const retryMessage = (message: AssistantMessage) => {
    if (pending) return;
    dispatch(messageRemoved(message.id));
    dispatch(askAssistant(message.text));
  };

  const isEmpty = messages.length === 0;

  // The gated branch and the chat header are the same route; one heading
  // literal keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="min-w-0 text-sm @md:text-base font-semibold text-stone-900 dark:text-stone-100 truncate">
      دستیار هوشمند آوید
    </h1>
  );

  if (!aiAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="دستیار هوشمند در پلن فعلی شما فعال نیست"
          description="برای استفاده از دستیار هوشمند، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    // `@container` because the chat column tracks the rail and the sidebar, not
    // the viewport: at 1024px the column is ~330px wide even though the window
    // is past every `sm:`/`md:` breakpoint. Cards inside size against it.
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Picker and chat are one column. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <AssistantConversationList />

        <section className="@container flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm">
          <header className="flex shrink-0 items-center gap-2 p-2.5 @md:p-3 border-b border-stone-200 dark:border-white/10">
            <span className="shrink-0 w-9 h-9 rounded-xl bg-ember-500 dark:bg-ember-600 text-white grid place-items-center">
              <Sparkles className="w-5 h-5" />
            </span>
            {pageTitle}

            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={isEmpty}
              aria-label="پاک کردن گفتگو"
              title="پاک کردن گفتگو"
              className="ms-auto shrink-0 w-9 h-9 grid place-items-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </header>

          <div
            ref={listRef}
            className="min-h-0 flex-1 overflow-y-auto p-2.5 @md:p-4 space-y-3"
          >
            {isEmpty ? (
              <EmptyState />
            ) : (
              messages.map((message) => (
                <AssistantMessageItem
                  key={message.id}
                  message={message}
                  onRetry={retryMessage}
                  onClarificationPick={sendClarification}
                  pending={pending}
                />
              ))
            )}

            {pending && <TypingIndicator />}
          </div>

          {/* Pinned to the bottom of the column and padded past the home indicator,
              so the composer never sits under the gesture bar or the URL bar.
              On the phone it additionally floats above the fixed bottom tab
              bar (`bottom-14`-ish plus the safe area); from `md` there is no
              tab bar and it pins to the column edge again. The bottom padding
              is spelled out per side rather than left to `p-*`, so the
              safe-area inset survives the container-query padding above it. */}
          <footer className="sticky bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))] md:bottom-0 z-10 shrink-0 space-y-2 border-t border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 px-3 @md:px-4 pt-2 @md:pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] @md:pb-[calc(1rem_+_env(safe-area-inset-bottom))]">
            {error && (
              <p className="text-sm text-red-500 dark:text-red-400" role="alert">
                {error.message?.trim()
                  ? error.message
                  : "ارسال پیام انجام نشد. دوباره تلاش کن."}
              </p>
            )}

            {/* Ready-made prompts: minimal, above the input, not beside the chat. */}
            <AssistantQuickPrompts onPick={pickPrompt} />

            <AssistantComposer
              draft={draft}
              onDraftChange={setDraft}
              onSend={send}
              pending={pending}
            />
          </footer>
        </section>
      </div>

      <ConfirmDialog
        isOpen={confirmClear}
        title="پاک کردن گفتگو"
        description="گفتگو از صفحه پاک می‌شود. گفتگوهای ذخیره‌شده در فهرست گفتگوها باقی می‌مانند و دوباره قابل باز کردن هستند."
        confirmText="پاک کن"
        cancelText="انصراف"
        onConfirm={() => {
          dispatch(conversationCleared());
          setConfirmClear(false);
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
