"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/libs/utils";

export interface InsightTab {
  id: string;
  label: string;
  content: ReactNode;
}

export interface InsightTabsProps {
  tabs: InsightTab[];
  /** Accessible name of the tab list. */
  label?: string;
}

/**
 * Accessible segmented tabs without Radix.
 *
 * Only the active panel is mounted, so the three Chart.js canvases never exist
 * at the same time. Keyboard follows the ARIA tabs pattern with a roving
 * `tabIndex`: Left/Right move (and wrap) in RTL reading order, Home/End jump to
 * the ends, and focus follows selection so the next arrow press lands on the
 * newly selected tab.
 */
export default function InsightTabs({
  tabs,
  label = "تحلیل فروش",
}: InsightTabsProps) {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusTab = (index: number) => {
    if (tabs.length === 0) return;
    const next = ((index % tabs.length) + tabs.length) % tabs.length;
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.key === "ArrowLeft") {
      // RTL: the next tab sits to the left.
      event.preventDefault();
      focusTab(index + 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focusTab(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(tabs.length - 1);
    }
  };

  const current = tabs[active];

  if (tabs.length === 0) return null;

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className="flex gap-1 overflow-x-auto pb-0.5 -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab, index) => {
          const selected = index === active;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`insight-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`insight-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              onClick={() => setActive(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm transition motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50",
                selected
                  ? "border-ember-500 bg-ember-500 text-white hover:bg-ember-600"
                  : "border-stone-200 bg-white text-stone-600 hover:border-ember-500 dark:border-white/10 dark:bg-night-800 dark:text-stone-300 dark:hover:border-ember-500"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {current && (
        <div
          role="tabpanel"
          id={`insight-panel-${current.id}`}
          aria-labelledby={`insight-tab-${current.id}`}
          tabIndex={0}
          className="mt-4 focus:outline-none"
        >
          {current.content}
        </div>
      )}
    </div>
  );
}
