import { QUICK_PROMPTS } from "@/features/assistant/catalog";

/**
 * Prompt chips that fill the composer for review — never send directly and
 * never replace an existing draft silently (the page merges, §2).
 *
 * Rendered where they belong: starters inside an untouched transcript and
 * follow-ups under the answer they came from. No permanent row sits on the
 * composer any more.
 */
export function AssistantQuickPrompts({
  onPick,
  prompts = QUICK_PROMPTS,
  label,
}: {
  onPick: (prompt: string) => void;
  prompts?: string[];
  /** Accessible group name, e.g. «پیشنهادهای شروع گفتگو». */
  label?: string;
}) {
  if (prompts.length === 0) return null;
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      className="flex flex-wrap gap-1.5"
    >
      {prompts.map((prompt) => (
        <button
          key={prompt}
          type="button"
          onClick={() => onPick(prompt)}
          className="shrink-0 max-w-full rounded-full border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 px-3 py-1 text-sm text-stone-800 dark:text-stone-100 hover:border-ember-500 dark:hover:border-ember-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 active:scale-[0.98] motion-reduce:transform-none transition-all cursor-pointer"
        >
          <span className="block truncate">{prompt}</span>
        </button>
      ))}
    </div>
  );
}
