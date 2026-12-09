"use client";

import { Card } from "@/components/Card";
import { AssistantQuickPrompts } from "./AssistantToolsSheet";

/**
 * Desktop rail of the assistant page: the prompts the owner can send as they
 * are. Picking one fills the composer instead of sending right away, so it can
 * be reworded before it runs.
 *
 * `hidden lg:block` on purpose — below `lg` there is no second vertical menu
 * next to the dashboard sidebar, which is the layout that breaks at 300px. From
 * `lg` it is a stretched sibling that scrolls on its own.
 */
export default function AssistantRail({
  onPick,
}: {
  onPick: (prompt: string) => void;
}) {
  return (
    <aside className="hidden lg:block lg:w-80 shrink-0 min-h-0 overflow-y-auto space-y-4 pb-2">
      <Card className="p-4 lg:p-5">
        <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
          پیام‌های آماده
        </h3>

        <div className="mt-4">
          <AssistantQuickPrompts onPick={onPick} />
        </div>
      </Card>
    </aside>
  );
}
