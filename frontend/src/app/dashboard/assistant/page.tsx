"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useReducedMotion } from "framer-motion";
import {
  ArrowDown,
  ArrowRight,
  MessageSquare,
  MoreVertical,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/Badge";
import Modal from "@/components/Modal";
import { formatNumber } from "@/libs/price";
import { notifyError } from "@/libs/toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  askAssistant,
  deleteAssistantConversation,
} from "@/store/assistant/action";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  conversationCleared,
  messageRemoved,
} from "@/store/assistant/assistantSlice";
import AssistantComposer from "@/components/assistant/AssistantComposer";
import AssistantConversationList from "@/components/assistant/AssistantConversationList";
import AssistantMessageItem from "@/components/assistant/AssistantMessageItem";
import type { AssistantMessage } from "@/features/assistant/types";
import { STARTER_PROMPTS } from "@/features/assistant/catalog";
import {
  exitDestination,
  followUpPrompts,
  isNearBottom,
  keyboardViewportHeight,
  mergeDraftForPrompt,
  resolveBackAction,
} from "@/features/assistant/mobile-chat";
import { AssistantQuickPrompts } from "@/components/assistant/AssistantToolsSheet";

/**
 * "در حال دریافت پاسخ…" — announced once to a screen reader (§2), with the
 * dots kept visual only so the status is not read dot by dot.
 */
function TypingIndicator() {
  return (
    <div className="flex justify-end" role="status" aria-live="polite">
      <div className="min-w-0 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 px-3 py-2.5 shadow-sm">
        <span className="sr-only">در حال دریافت پاسخ…</span>
        <div aria-hidden="true" className="flex items-center gap-1">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="h-2 w-2 rounded-full bg-ember-500 animate-pulse motion-reduce:animate-none"
              style={{ animationDelay: `${index * 150}ms` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Shown only on an untouched conversation: what to ask, in as few words as
 * it takes. The starters live here in the transcript — not in a permanent
 * row over the composer (§2).
 */
function EmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="flex flex-col items-center text-center py-4">
      <span className="w-12 h-12 rounded-2xl bg-ember-500 dark:bg-ember-600 text-white grid place-items-center shadow-sm">
        <Sparkles className="w-5 h-5" />
      </span>
      <h2 className="text-base font-bold text-stone-900 dark:text-stone-100 mt-3">
        از دستیار چه می‌خواهی؟
      </h2>
      <p className="text-sm text-stone-500 dark:text-stone-400 mt-2 max-w-sm">
        گزارش بگیر یا بگو چه چیزی باید تغییر کند.
      </p>
      <div className="mt-4 w-full max-w-sm">
        <AssistantQuickPrompts
          prompts={STARTER_PROMPTS}
          onPick={onPick}
          label="پیشنهادهای شروع گفتگو"
        />
      </div>
    </div>
  );
}

/**
 * The assistant's home as a focused chat (§2/§4): one bar on top (back,
 * title, «گفتگوها», options), only the transcript scrolling in the middle,
 * and the composer pinned as the bottom row of a
 * `grid-rows-[auto_minmax(0,1fr)_auto]` shell. History is an independent
 * sheet over the chat — opening or closing it never moves the reading
 * position, the messages or the draft.
 *
 * On the phone the shell bleeds past the dashboard gutters (the tab bar is
 * hidden on this route, see `libs/shell.ts`); from `md` it is the familiar
 * card inside the dashboard column. `@container` still sizes everything
 * inside against the chat column, not the viewport (§5 of frontend/AGENTS).
 *
 * Scroll follows the tail only while the reader is near it (§2): sending
 * jumps to the end, a late answer while reading history does not, and
 * «رفتن به آخر گفتگو» appears instead. Expanding a report's details never
 * scrolls — the effect below depends on the message list, not on details.
 */
export default function AssistantPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const reduceMotion = useReducedMotion();
  const { messages, pending, error, activeConversationId, conversations } =
    useAppSelector((state) => state.assistant);
  const [draft, setDraft] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteCurrent, setConfirmDeleteCurrent] = useState(false);
  const [showJumpToEnd, setShowJumpToEnd] = useState(false);
  // Visual-viewport height while the software keyboard is up (§4 fallback);
  // `null` keeps the layout height. Listener is removed on unmount.
  const [keyboardHeight, setKeyboardHeight] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const conversationsButtonRef = useRef<HTMLButtonElement>(null);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const aiAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "ai");

  const hasUserMessage = messages.some((message) => message.role === "user");
  const isEmpty = messages.length === 0;
  const lastMessage = messages[messages.length - 1];
  const followUps =
    !pending && lastMessage?.role === "assistant"
      ? followUpPrompts(lastMessage)
      : [];
  const activeTitle =
    conversations.find((conversation) => conversation.id === activeConversationId)
      ?.title ?? "گفتگوی جاری";

  const scrollToEnd = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTo({
      top: list.scrollHeight,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [reduceMotion]);

  // Follow the tail only when the reader is already there (or just sent).
  useEffect(() => {
    if (stickToBottomRef.current) scrollToEnd();
  }, [messages.length, pending, scrollToEnd]);

  // Keyboard fallback: pin the shell to the visual viewport only while a
  // keyboard-sized shrink is present; URL-bar traffic leaves it alone.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const onResize = () => {
      setKeyboardHeight(
        keyboardViewportHeight(window.innerHeight, viewport.height)
      );
    };
    onResize();
    viewport.addEventListener("resize", onResize);
    return () => {
      viewport.removeEventListener("resize", onResize);
      setKeyboardHeight(null);
    };
  }, []);

  const onListScroll = () => {
    const list = listRef.current;
    if (!list) return;
    const nearBottom = isNearBottom({
      scrollTop: list.scrollTop,
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
    });
    stickToBottomRef.current = nearBottom;
    setShowJumpToEnd((current) => (nearBottom ? false : current || true));
  };

  const jumpToEnd = () => {
    stickToBottomRef.current = true;
    setShowJumpToEnd(false);
    scrollToEnd();
  };

  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) menuButtonRef.current?.focus();
  }, []);

  // Close the options menu on outside click / Escape, returning focus to
  // its button when dismissed by keyboard (§2).
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu(true);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, closeMenu]);

  const send = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed || pending) return;
    stickToBottomRef.current = true;
    setShowJumpToEnd(false);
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
    stickToBottomRef.current = true;
    setShowJumpToEnd(false);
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

  /**
   * Picking a starter/follow-up fills the composer for review — merged into
   * any existing draft, never replacing it silently (§2) — and returns
   * focus to the field.
   */
  const pickPrompt = (prompt: string) => {
    setDraft((current) => mergeDraftForPrompt(current, prompt));
    composerRef.current?.focus();
  };

  /** Resend a turn that failed to land, replacing the failed bubble. */
  const retryMessage = (message: AssistantMessage) => {
    if (pending) return;
    stickToBottomRef.current = true;
    setShowJumpToEnd(false);
    dispatch(messageRemoved(message.id));
    dispatch(askAssistant(message.text));
  };

  /** Back closes the open layer first; only then does it leave the chat. */
  const goBack = () => {
    const action = resolveBackAction({ sheetOpen, menuOpen });
    if (action === "close-sheet") {
      setSheetOpen(false);
      return;
    }
    if (action === "close-menu") {
      closeMenu(true);
      return;
    }
    const canGoBack =
      typeof window !== "undefined" && window.history.length > 1;
    if (exitDestination(canGoBack) === "back") router.back();
    else router.push("/dashboard/more");
  };

  const confirmDeleteCurrentConversation = async () => {
    setConfirmDeleteCurrent(false);
    setMenuOpen(false);
    if (activeConversationId) {
      try {
        await dispatch(
          deleteAssistantConversation(activeConversationId)
        ).unwrap();
      } catch (err) {
        notifyError(err, "گفتگو حذف نشد.");
      }
      return;
    }
    // No server conversation yet: clearing is local only.
    dispatch(conversationCleared());
  };

  // The gated branch and the chat header are the same route; one heading
  // literal keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="min-w-0 text-base font-semibold text-stone-900 dark:text-stone-100 truncate">
      دستیار آوید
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
    // Focused shell: bleeds past the mobile gutters (tab bar hidden here),
    // a card again from `md`. The keyboard pin overrides the height only
    // while the visual viewport is keyboard-shrunk.
    <div
      style={keyboardHeight ? { height: `${keyboardHeight}px` } : undefined}
      className="-mx-3 -mt-3 sm:-mx-4 sm:-mt-4 md:mx-0 md:mt-0 h-[calc(100%_+_0.75rem)] sm:h-[calc(100%_+_1rem)] md:h-full"
    >
      <section className="@container grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-sand-50 dark:bg-night-900 md:rounded-2xl md:bg-white md:dark:bg-night-800 md:border md:border-stone-200 md:dark:border-white/10 md:shadow-sm">
        <header className="relative flex shrink-0 items-center gap-1.5 border-b border-stone-200 dark:border-white/10 bg-cream-50 dark:bg-night-800 px-2.5 @md:px-3 [padding-top:max(0.5rem,env(safe-area-inset-top))] pb-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="بازگشت"
            title="بازگشت"
            className="shrink-0 w-11 h-11 grid place-items-center rounded-lg text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer"
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <span className="shrink-0 w-9 h-9 rounded-xl bg-ember-500 dark:bg-ember-600 text-white grid place-items-center">
            <Sparkles className="w-5 h-5" />
          </span>
          {pageTitle}

          <button
            ref={conversationsButtonRef}
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-haspopup="dialog"
            className="ms-auto shrink-0 min-h-11 flex items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer"
          >
            <MessageSquare className="w-5 h-5 shrink-0" />
            <span>گفتگوها</span>
            {conversations.length > 0 && (
              <Badge tone="neutral" className="shrink-0">
                {formatNumber(conversations.length)}
              </Badge>
            )}
          </button>

          <div ref={menuRef} className="relative shrink-0">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="گزینه‌های گفتگو"
              title="گزینه‌های گفتگو"
              className="w-11 h-11 grid place-items-center rounded-lg text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="گزینه‌های گفتگو"
                className="absolute end-0 top-full z-30 mt-1 min-w-48 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-lg p-1.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    // Land focus on the persistent «گفتگوها» button first, so
                    // the sheet's focus-return has an element that survives
                    // the menu closing (§2).
                    conversationsButtonRef.current?.focus();
                    setSheetOpen(true);
                  }}
                  className="flex w-full min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  گفتگوی جدید
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasUserMessage}
                  onClick={() => {
                    closeMenu(false);
                    setConfirmDeleteCurrent(true);
                  }}
                  className="flex w-full min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  حذف گفتگو
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="relative min-h-0">
          {/* While «رفتن به آخر گفتگو» floats over the list, the list reserves
              `pb-20` for it (swapping `py-3`, never stacking `py-3` + `pb-20`)
              so the button never covers the last turns or their follow-ups. */}
          <div
            ref={listRef}
            onScroll={onListScroll}
            className={`min-h-0 h-full overflow-y-auto overscroll-contain px-3 @md:px-4 space-y-4 ${
              showJumpToEnd ? "pt-3 pb-20" : "py-3"
            }`}
          >
            {isEmpty ? (
              <EmptyState onPick={pickPrompt} />
            ) : (
              <>
                {messages.map((message) => (
                  <AssistantMessageItem
                    key={message.id}
                    message={message}
                    onRetry={retryMessage}
                    onClarificationPick={sendClarification}
                    pending={pending}
                  />
                ))}

                {!hasUserMessage && (
                  <AssistantQuickPrompts
                    prompts={STARTER_PROMPTS}
                    onPick={pickPrompt}
                    label="پیشنهادهای شروع گفتگو"
                  />
                )}

                {pending && <TypingIndicator />}

                {followUps.length > 0 && (
                  <div className="min-w-0">
                    <p className="text-xs text-stone-500 dark:text-stone-400 mb-1.5">
                      پیشنهاد بعدی
                    </p>
                    <AssistantQuickPrompts
                      prompts={followUps}
                      onPick={pickPrompt}
                      label="پیشنهادهای بعدی"
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {showJumpToEnd && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              <button
                type="button"
                onClick={jumpToEnd}
                className="pointer-events-auto min-h-11 flex items-center gap-1.5 rounded-full border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 px-3.5 text-sm font-medium text-stone-800 dark:text-stone-100 shadow-md hover:border-ember-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 active:scale-[0.98] motion-reduce:transform-none transition-all cursor-pointer"
              >
                <ArrowDown className="w-4 h-4 shrink-0" />
                رفتن به آخر گفتگو
              </button>
            </div>
          )}
        </div>

        <footer className="shrink-0 border-t border-stone-200 dark:border-white/10 bg-cream-50 dark:bg-night-800 px-3 @md:px-4 pt-2 @md:pt-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] @md:pb-[calc(1rem_+_env(safe-area-inset-bottom))]">
          {error && (
            <p className="text-sm text-red-500 dark:text-red-400 mb-2" role="alert">
              {error.message?.trim()
                ? error.message
                : "ارسال پیام انجام نشد. دوباره تلاش کن."}
            </p>
          )}

          <AssistantComposer
            draft={draft}
            onDraftChange={setDraft}
            onSend={send}
            pending={pending}
            inputRef={composerRef}
          />
        </footer>
      </section>

      <Modal
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="گفتگوها"
        mobileSheet
        maxWidth="max-w-md"
      >
        {sheetOpen && (
          <AssistantConversationList onClose={() => setSheetOpen(false)} />
        )}
      </Modal>

      <ConfirmDialog
        isOpen={confirmDeleteCurrent}
        title="حذف گفتگو"
        description={
          activeConversationId
            ? `«${activeTitle}» برای همیشه حذف می‌شود و پیام‌هایش دیگر قابل بازیابی نیست.`
            : "گفتگوی جاری از صفحه پاک می‌شود. گفتگوهای ذخیره‌شده در فهرست گفتگوها باقی می‌مانند."
        }
        confirmText="حذف گفتگو"
        cancelText="انصراف"
        onConfirm={confirmDeleteCurrentConversation}
        onCancel={() => setConfirmDeleteCurrent(false)}
      />
    </div>
  );
}
