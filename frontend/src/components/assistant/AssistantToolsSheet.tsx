import { QUICK_PROMPTS } from "@/features/assistant/catalog";

/**
 * «پیام‌های آماده» — the preset prompts, as a plain list of buttons.
 *
 * This used to be a bottom sheet of tools; it is now just the list, and the rail
 * renders it directly. The file name is left alone on purpose — renaming it is
 * the orchestrator's call, not a side effect of a layout change.
 *
 * Picking one fills the composer rather than sending, so the owner can reword
 * the request before it runs.
 */
export function AssistantQuickPrompts({
  onPick,
}: {
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {QUICK_PROMPTS.map((prompt) => (
        <button
          key={prompt}
          type="button"
          onClick={() => onPick(prompt)}
          className="shrink-0 max-w-[60%] truncate rounded-full border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 px-2.5 py-0.5 text-xs text-stone-800 dark:text-stone-100 hover:border-ember-500 dark:hover:border-ember-400 active:scale-[0.98] motion-reduce:transform-none transition-all cursor-pointer"
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}
