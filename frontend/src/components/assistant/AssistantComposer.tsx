"use client";

import {
  FormEvent,
  KeyboardEvent,
  RefObject,
  useEffect,
  useRef,
} from "react";
import { Send, Sparkles } from "lucide-react";
import { Button } from "@/components/Button";
import { ASSISTANT_PROMPT_MAX_LENGTH } from "@/features/assistant/wire";

/** Five rows is as tall as the box gets — `max-h-30` on the field is the same 120px. */
const MAX_ROWS = 5;
/** One row of `text-sm leading-6`. */
const ROW_HEIGHT = 24;

interface AssistantComposerProps {
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (prompt: string) => void;
  pending: boolean;
  /** Lets the page return focus to the field after a starter pick (§2). */
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}

/**
 * The message box.
 *
 * A textarea rather than an input: an assistant answer is a paragraph, so the
 * owner writes one too. It grows to five rows and then scrolls, because a box
 * that keeps growing eats the conversation on a 360px screen. Enter sends on a
 * desktop keyboard and breaks the line on a phone (§2); Shift+Enter always
 * breaks the line. The field stays editable while a reply is in flight — the
 * next draft can be typed, just not sent — and the send button keeps a 44px
 * touch target so it is tappable with a thumb. Body text is 16px (`text-base`)
 * so phones do not zoom the page on focus.
 */
export default function AssistantComposer({
  draft,
  onDraftChange,
  onSend,
  pending,
  inputRef,
}: AssistantComposerProps) {
  const ownFieldRef = useRef<HTMLTextAreaElement>(null);
  const fieldRef = inputRef ?? ownFieldRef;
  const canSend = draft.trim().length > 0 && !pending;

  // Grow with the text, then hold at five rows and scroll inside the field.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;

    const limit = ROW_HEIGHT * MAX_ROWS;
    field.style.height = "auto";
    const wanted = field.scrollHeight;
    field.style.height = `${Math.min(wanted, limit)}px`;
    field.style.overflowY = wanted > limit ? "auto" : "hidden";
  }, [draft, fieldRef]);

  const send = () => {
    if (!canSend) return;
    onSend(draft);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    // Mid-composition the Enter belongs to the IME, not to us.
    if (event.nativeEvent.isComposing) return;
    // On a phone Enter is a newline, not a send (§2): the soft keyboard's
    // return key breaking the line is the behaviour thumbs expect. A fine
    // pointer (desktop keyboard) keeps Enter-to-send.
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches
    ) {
      return;
    }

    event.preventDefault();
    send();
  };

  return (
    <div>
      <form onSubmit={handleSubmit} className="flex items-end gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Sparkles className="absolute start-3 top-3 w-4 h-4 text-stone-400 dark:text-stone-500 pointer-events-none" />
          <textarea
            ref={fieldRef}
            dir="rtl"
            rows={1}
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={ASSISTANT_PROMPT_MAX_LENGTH}
            placeholder="مثلاً: گزارش فروش هفته گذشته را بده"
            aria-label="پیام به دستیار هوشمند"
            className="w-full min-h-11 max-h-30 resize-none rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 ps-9 pe-3 py-2 text-base leading-6 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-ember-500 dark:focus:ring-ember-400 transition motion-reduce:transition-none overflow-y-auto"
          />
        </div>

        {/* 44px square: the one control on this screen that is used one-handed. */}
        <Button
          type="submit"
          variant="default"
          size="sm"
          disabled={!canSend}
          aria-label={pending ? "در حال ارسال..." : "ارسال پیام"}
          title={pending ? "در حال ارسال..." : "ارسال پیام"}
          className="shrink-0 w-11 h-11"
        >
          <Send className="w-5 h-5" />
        </Button>
      </form>

      {/* Keyboard hint only where there is one: a phone keyboard shows its own
          return key, and the row is better spent on the conversation. Gated
          in pure CSS (`pointer: coarse`) so it never paints before an effect
          settles; hidden on touch devices at any width. */}
      <p className="hidden @sm:block [@media(pointer:coarse)]:hidden text-xs text-stone-500 dark:text-stone-400 mt-1.5">
        Enter برای ارسال · Shift+Enter برای خط جدید
      </p>
    </div>
  );
}
