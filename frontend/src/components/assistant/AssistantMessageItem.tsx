"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronDown, Info, RotateCcw, Sparkles } from "lucide-react";
import { Badge } from "@/components/Badge";
import { formatNumber } from "@/libs/price";
import AssistantActionCard from "./AssistantActionCard";
import AssistantMarkdown from "./AssistantMarkdown";
import AssistantReportCard from "./AssistantReportCard";
import { isActionExpired } from "@/features/assistant/conversation-draft";
import {
  clarificationChips,
  evidenceSummaries,
  groundingBadge,
  truncationNotice,
} from "@/features/assistant/grounding";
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
  onClarificationPick,
  pending,
}: {
  message: AssistantMessage;
  onRetry?: (message: AssistantMessage) => void;
  /**
   * Sends the structured pick (سند §۵): the label text for the transcript
   * plus the clarification/option ids the server resumes the call with.
   */
  onClarificationPick?: (pick: {
    text: string;
    clarificationId: string;
    optionId: string;
  }) => void;
  /** Disables the clarification chips while the assistant is thinking. */
  pending?: boolean;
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

  const chips = clarificationChips(message.clarification);
  const badge = groundingBadge(message.grounding);
  const clarificationExpired =
    message.clarification !== undefined &&
    isActionExpired(message.clarification.expiresAt);
  const sources = evidenceSummaries(message.evidence);
  // A truncated report already carries its own footer note; only the
  // answer-level flag adds the notice, and never both at once.
  const truncationNote = truncationNotice(
    message.truncated,
    message.report?.truncated
  );

  return (
    <motion.div {...enter} className="flex justify-end gap-2">
      <div className="min-w-0 max-w-full @md:max-w-[85%] rounded-2xl bg-stone-100 dark:bg-white/5 border border-stone-200 dark:border-white/10 px-3 py-2.5 shadow-sm">
        {message.demo && (
          <Badge tone="neutral" className="mb-1.5">
            نسخه نمایشی — اعداد واقعی نیست
          </Badge>
        )}
        <AssistantMarkdown text={message.text} />
        {badge && (
          <Badge tone={badge.tone} className="mt-1.5 mb-0.5">
            {badge.label}
          </Badge>
        )}

        {/* Clarification: the ambiguous name resolves to one of these owned
            rows. A chip sends the structured pick (clarification id + option
            id) so the server resumes the exact interrupted call (سند §۵). */}
        {chips.length > 0 && (
          <div className="mt-2">
            <ul className="flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <li key={chip.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() =>
                      onClarificationPick?.({
                        text: chip.message,
                        clarificationId: message.clarification?.id ?? "",
                        optionId: chip.id,
                      })
                    }
                    disabled={pending || clarificationExpired}
                    aria-label={chip.ariaLabel}
                    className="max-w-full flex items-center gap-1.5 rounded-full border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 hover:border-ember-500 hover:bg-ember-50 dark:hover:bg-ember-500/10 focus:outline-none focus:ring-2 focus:ring-ember-500 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <span className="min-w-0 truncate font-medium">
                      {chip.label}
                    </span>
                    {chip.hint && (
                      <span className="min-w-0 truncate text-stone-500 dark:text-stone-400">
                        ({chip.hint})
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {clarificationExpired && (
              <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
                اعتبار این انتخاب تمام شد؛ دوباره بپرس.
              </p>
            )}
          </div>
        )}

        {message.report && <AssistantReportCard report={message.report} />}

        {message.action && <AssistantActionCard action={message.action} />}

        {/* Grounded sources: one collapsed expander per tool run, so the answer
            stays readable and the provenance is there when it is questioned. */}
        {sources.length > 0 && (
          <div className="mt-2 space-y-1.5">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
              منابع این پاسخ
            </p>
            {sources.map((source) => (
              <details
                key={source.id}
                className="group rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 overflow-hidden"
              >
                <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-2 text-xs text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500 [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                  <span className="min-w-0 break-words">{source.title}</span>
                </summary>

                <div className="px-2.5 pb-2.5 space-y-1.5 text-xs text-stone-600 dark:text-stone-300">
                  {source.args.length > 0 && (
                    <dl className="space-y-1">
                      {source.args.map((arg) => (
                        <div
                          key={arg.key}
                          className="flex flex-wrap gap-x-2 min-w-0"
                        >
                          <dt className="text-stone-500 dark:text-stone-400">
                            <span dir="ltr">{arg.key}:</span>
                          </dt>
                          <dd
                            dir="auto"
                            className="min-w-0 break-words text-stone-700 dark:text-stone-300"
                          >
                            {arg.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {source.rowCount !== undefined && (
                    <p>تعداد ردیف: {formatNumber(source.rowCount)}</p>
                  )}

                  {source.window && (
                    <p className="flex flex-wrap items-center gap-1">
                      <span>بازه:</span>
                      <span>از</span>
                      <span dir="ltr">{source.window.from}</span>
                      <span>تا</span>
                      <span dir="ltr">{source.window.to}</span>
                    </p>
                  )}

                  {source.sourcePath && (
                    <p className="flex flex-wrap items-center gap-1">
                      <span className="text-stone-500 dark:text-stone-400">
                        منبع راهنما:
                      </span>
                      <span dir="ltr" className="break-all">
                        {source.sourcePath}
                      </span>
                    </p>
                  )}

                  {source.dashboardPath && (
                    <p>
                      <Link
                        href={source.dashboardPath}
                        className="text-ember-700 dark:text-ember-300 hover:underline font-medium transition-colors motion-reduce:transition-none"
                      >
                        مشاهده در داشبورد
                      </Link>
                    </p>
                  )}

                  {source.sourceIds.length > 0 && (
                    <div className="min-w-0">
                      <p className="text-stone-500 dark:text-stone-400">
                        شناسه‌های منبع:
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {source.sourceIds.map((id) => (
                          <li
                            key={id}
                            dir="ltr"
                            className="break-all text-stone-600 dark:text-stone-400"
                          >
                            {id}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}

        {/* Truncation is a note, not an error: the answer is a prefix of what
            the tools saw, and a narrower question can still be answered. */}
        {truncationNote && (
          <p className="mt-2 flex items-start gap-2 rounded-xl bg-stone-100 dark:bg-white/5 px-2.5 py-2 text-xs text-stone-600 dark:text-stone-300">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-ember-600 dark:text-ember-200" />
            <span className="min-w-0 break-words">{truncationNote}</span>
          </p>
        )}
      </div>

      {/* The avatar costs 44px of a 300px column, which is a lot for decoration —
          it earns its place only once the column is wide enough to spare it. */}
      <span className="hidden @sm:grid shrink-0 w-8 h-8 rounded-xl bg-ember-500 dark:bg-ember-600 text-white place-items-center">
        <Sparkles className="w-4 h-4" />
      </span>
    </motion.div>
  );
}
