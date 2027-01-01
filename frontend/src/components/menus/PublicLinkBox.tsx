"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { getPublicMenuUrl } from "@/libs/menu-image";
import { notifySuccess, notifyError } from "@/libs/toast";

interface PublicLinkBoxProps {
  slug: string | null | undefined;
  compact?: boolean;
}

/**
 * Shows the public storefront link for a menu with copy + open actions.
 * Hidden-safe: renders a hint when the menu has no slug yet.
 */
export function PublicLinkBox({ slug, compact = false }: PublicLinkBoxProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!slug) {
    return (
      <p className="text-xs text-stone-500 dark:text-stone-400">
        پس از ذخیره منو، لینک عمومی آن اینجا نمایش داده می‌شود.
      </p>
    );
  }

  const href = getPublicMenuUrl(slug);

  const copyLink = async () => {
    const absolute =
      typeof window !== "undefined"
        ? `${window.location.origin}${href}`
        : href;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied(true);
      notifySuccess("لینک عمومی منو کپی شد");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      notifyError("کپی انجام نشد؛ می‌توانید نشانی را انتخاب کنید.");
    }
  };

  return (
    <div
      className={
        compact
          ? "flex items-center gap-2"
          : "rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 space-y-2"
      }
    >
      {!compact && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
            لینک عمومی منو
          </p>
          {copied && <Badge tone="success">کپی شد</Badge>}
        </div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <code
          dir="ltr"
          className="flex-1 min-w-0 truncate text-xs rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 px-3 py-2 text-stone-700 dark:text-stone-300"
        >
          {href}
        </code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={copyLink}
          aria-label="کپی لینک عمومی"
          title="کپی لینک"
          className="shrink-0"
        >
          {copied ? <Check size={18} /> : <Copy size={18} />}
        </Button>
        <Link
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="مشاهده منوی عمومی"
          title="مشاهده"
          className="inline-flex items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-800 dark:text-stone-100 hover:border-ember-500 px-4 py-1.5 text-sm shrink-0"
        >
          <ExternalLink size={18} />
        </Link>
      </div>
    </div>
  );
}
