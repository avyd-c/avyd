import Link from "next/link";
import { ArrowLeft, Sparkles, type LucideIcon } from "lucide-react";

interface QuickLinkProps {
  title: string;
  description: string;
  href: string;
  /** Optional leading icon; the arrow is always shown on the end side. */
  icon?: LucideIcon;
  /** Assistant entry keeps a Sparkles marker; the tile itself stays flat. */
  featured?: boolean;
}

export default function QuickLink({
  title,
  description,
  href,
  icon: Icon,
  featured = false,
}: QuickLinkProps) {
  return (
    <Link
      href={href}
      className="block p-4 md:p-5 rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm hover:border-caramel-500/40 hover:shadow-md hover:scale-[1.01] active:scale-[0.99] motion-reduce:transform-none motion-reduce:transition-none transition-all"
    >
      <div className="flex items-center gap-3">
        {Icon && (
          <span className="w-10 h-10 rounded-xl bg-espresso-50 dark:bg-caramel-500/15 text-espresso-700 dark:text-caramel-300 grid place-items-center shrink-0">
            <Icon className="w-5 h-5" />
          </span>
        )}

        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-stone-100">
            <span className="truncate">{title}</span>
            {featured && (
              <Sparkles className="w-4 h-4 shrink-0 text-caramel-600 dark:text-caramel-300" />
            )}
          </h3>
          <p className="text-sm text-stone-600 dark:text-stone-300 mt-1 break-words">
            {description}
          </p>
        </div>

        <ArrowLeft className="w-5 h-5 text-stone-400 dark:text-stone-500 shrink-0" />
      </div>
    </Link>
  );
}
