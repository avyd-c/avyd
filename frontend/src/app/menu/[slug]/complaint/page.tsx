"use client";

import { useParams, useSearchParams } from "next/navigation";
import { MessageSquareWarning } from "lucide-react";
import { formatString } from "@/features/i18n/public-strings";
import {
  PublicStringsProvider,
  usePublicStrings,
} from "@/features/i18n/public-strings-context";
import { publicStrings } from "@/features/i18n/public-strings";
import { ComplaintForm } from "@/features/complaint/forms/ComplaintForm";

function ComplaintPageContent({ slug }: { slug: string }) {
  const { dir, strings: s } = usePublicStrings();

  return (
    <div
      dir={dir}
      className="min-h-dvh bg-sand-50 dark:bg-neutral-950 px-4 py-10"
    >
      <div className="w-full max-w-lg mx-auto rounded-2xl bg-sand-50 dark:bg-night-800 border border-ember-100 dark:border-white/10 shadow-lg p-6 sm:p-8 space-y-6">
        <header className="text-center space-y-2">
          <span className="w-14 h-14 rounded-full bg-ember-100 dark:bg-ember-700/40 text-ember-700 dark:text-ember-100 flex items-center justify-center mx-auto">
            <MessageSquareWarning size={24} />
          </span>
          <h1 className="text-xl font-bold text-gray-800 dark:text-white">
            {s.complaint_title}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
            {formatString(s.complaint_subtitle, { slug })}
          </p>
        </header>

        <ComplaintForm slug={slug} />
      </div>
    </div>
  );
}

export default function PublicComplaintPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const slug = Array.isArray(params.slug)
    ? params.slug[0]
    : (params.slug as string | undefined);
  const lang = searchParams.get("lang") ?? "fa";

  if (!slug) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-4 bg-sand-50 dark:bg-neutral-950">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {publicStrings(lang).complaint_loading}
        </p>
      </div>
    );
  }

  return (
    <PublicStringsProvider lang={lang}>
      <ComplaintPageContent slug={slug} />
    </PublicStringsProvider>
  );
}