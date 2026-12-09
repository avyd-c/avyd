"use client";

import { motion, useReducedMotion } from "framer-motion";
import { RotateCcw, Sparkles } from "lucide-react";
import { Badge } from "@/components/Badge";
import AssistantActionCard from "./AssistantActionCard";
import AssistantMarkdown from "./AssistantMarkdown";
import AssistantReportCard from "./AssistantReportCard";
import type { AssistantMessage } from "@/features/assistant/types";

/**
 * One turn of the conversation. The owner's messages sit at the start (right) and
 * the assistant's at the end (left), which `justify-start` / `justify-end`
 * already resolve in RTL — no manual left/right needed.
 *
 * The assistant's bubble comes before the avatar in the DOM because the first
 * item of an RTL `flex-row` is the rightmost: the avatar then lands on the outer
 * left edge of the group instead of between the bubble and the column edge.
 *
 * Sized with container queries, not viewport ones: at a 1024px window the chat
 * column is still ~330px wide, so `md:` breakpoints would size these bubbles
 * against a width they never have.
 */
export default function AssistantMessageItem({
  message,
  onRetry,
}: {
  message: AssistantMessage;
  onRetry?: (message: AssistantMessage) => void;
}) {
  const reduceMotion = useReducedMotion();
  const enter = {
    initial: reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduceMotion ? 0 : 0.2 },
  };

  if (message.role === "user") {
    return (
      <motion.div {...enter} className="flex justify-start items-center gap-1.5">
        {/* Retry affordance for a turn that did not land. Kept as an icon button
            beside the bubble so it never crowds the text and stays tappable. */}
        {message.failed && onRetry && (
          <button
            type="button"
            onClick={() => onRetry(message)}
            aria-label="ارسال مجدد پیام"
            title="ارسال مجدد"
            className="shrink-0 w-8 h-8 grid place-items-center rounded-lg text-stone-400 dark:text-stone-500 hover:text-ember-600 dark:hover:text-ember-200 hover:bg-ember-500/10 transition-colors motion-reduce:transition-none cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        {/* min-w-0 plus break-words: a long unbroken word (a price, a code) would
            otherwise refuse to shrink and push the bubble past the column. Kept
            as plain text on purpose — the owner's own words are not markdown, so
            an asterisk they typed stays an asterisk. */}
        <p
          className={`min-w-0 max-w-full @md:max-w-[85%] rounded-2xl bg-ember-100 dark:bg-ember-500/15 text-stone-900 dark:text-stone-100 px-3 py-2.5 text-sm leading-relaxed shadow-sm break-words whitespace-pre-wrap ${
            message.failed ? "opacity-70" : ""
          }`}
        >
          {message.text}
        </p>
      </motion.div>
    );
  }

  return (
    <motion.div {...enter} className="flex justify-end gap-2">
      <div className="min-w-0 max-w-full @md:max-w-[85%] rounded-2xl bg-stone-100 dark:bg-white/5 border border-stone-200 dark:border-white/10 px-3 py-2.5 shadow-sm">
        {message.demo && (
          <Badge tone="neutral" className="mb-1.5">
            نسخه نمایشی — اعداد واقعی نیست
          </Badge>
        )}
        <AssistantMarkdown text={message.text} />

        {message.report && <AssistantReportCard report={message.report} />}

        {message.action && <AssistantActionCard action={message.action} />}
      </div>

      {/* The avatar costs 44px of a 300px column, which is a lot for decoration —
          it earns its place only once the column is wide enough to spare it. */}
      <span className="hidden @sm:grid shrink-0 w-8 h-8 rounded-xl bg-ember-500 dark:bg-ember-600 text-white place-items-center">
        <Sparkles className="w-4 h-4" />
      </span>
    </motion.div>
  );
}
