import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { ASSISTANT_CAPABILITIES } from "@/features/assistant/catalog";

/**
 * Dashboard spotlight for the assistant. Palm Leaf accents on a flat card: the
 * call to action, not a gradient banner.
 */
export default function AssistantSpotlight() {
  return (
    <Card className="p-5 md:p-6">
      <Badge tone="neutral">
        <Sparkles className="w-4 h-4" />
        دستیار هوشمند آوید
      </Badge>

      <h2 className="text-xl md:text-2xl font-bold mt-4 text-stone-900 dark:text-stone-100">
        کسب‌وکارت را برایت تحلیل می‌کند
      </h2>
      <p className="text-sm text-stone-500 dark:text-stone-400 mt-2 leading-relaxed max-w-xl">
        بگو چه گزارشی می‌خواهی یا چه چیزی باید تغییر کند. دستیار گزارش را
        می‌سازد و تغییرات را قبل از اجرا نشانت می‌دهد.
      </p>

      <ul className="flex flex-wrap gap-2 mt-5">
        {ASSISTANT_CAPABILITIES.map((capability) => (
          <li
            key={capability.title}
            className="flex items-center gap-2 rounded-full border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-white/5 px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300"
          >
            <capability.icon className="w-4 h-4 text-ember-600 dark:text-ember-200" />
            {capability.title}
          </li>
        ))}
      </ul>

      <Link
        href="/dashboard/assistant"
        className="inline-flex items-center gap-2 mt-6 px-5 py-2.5 rounded-xl bg-ember-500 hover:bg-ember-600 text-white font-semibold text-sm shadow-sm transition active:scale-[0.97] motion-reduce:active:scale-100 motion-reduce:transition-none"
      >
        گفتگو با دستیار
        <ArrowLeft className="w-4 h-4" />
      </Link>
    </Card>
  );
}
