import type { Metadata } from "next";
import { AlertTriangle, WifiOff, ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { getPublicMenuCached } from "@/libs/public-menu";
import {
  languageDir,
  DEFAULT_MENU_LANGUAGE,
} from "@/features/menu/languages";
import { PublicStringsProvider } from "@/features/i18n/public-strings-context";
import { formatString, publicStrings } from "@/features/i18n/public-strings";
import PublicMenuClient from "@/components/menus/PublicMenuClient";

/*
 * Server-rendered public menu. The menu (including the owner's theme choice)
 * is fetched on the server, so the first paint already carries the right
 * palette: no client-side loader, no light skeleton flashing before a dark
 * (`midnight`) menu, and no `next-themes` round-trip. Everything that needs
 * the browser (localStorage cart, persisted language) hydrates inside
 * `PublicMenuClient` without refetching.
 */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
};

function requestedLang(
  searchLang: string | undefined
): string | undefined {
  return typeof searchLang === "string" && searchLang.trim()
    ? searchLang.trim()
    : undefined;
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { lang: searchLang } = await searchParams;
  const result = await getPublicMenuCached(slug, requestedLang(searchLang));
  if (!result.ok) return {};
  const menu = result.menu;
  const lang = menu.lang || menu.defaultLanguage || DEFAULT_MENU_LANGUAGE;
  return {
    title: formatString(publicStrings(lang).menu_page_title, {
      name: menu.name,
    }),
  };
}

export default async function PublicMenuPage({
  params,
  searchParams,
}: PageProps) {
  const { slug } = await params;
  const { lang: searchLang } = await searchParams;
  const wanted = requestedLang(searchLang);

  const result = await getPublicMenuCached(slug, wanted);

  // Before the menu resolves the language is still the default, so these two
  // screens render in Persian on first paint — same as before, minus the
  // client-side fetch loop.
  const fallbackLang = wanted ?? DEFAULT_MENU_LANGUAGE;
  const fallbackStrings = publicStrings(fallbackLang);
  const fallbackDir = languageDir(fallbackLang);

  if (!result.ok) {
    if (result.reason === "not-found") {
      return (
        <PublicStringsProvider lang={fallbackLang}>
          <div
            className="min-h-dvh flex items-center justify-center p-4 bg-amber-50"
            dir={fallbackDir}
          >
            <div className="w-full max-w-md rounded-2xl bg-white border border-ember-100 shadow-lg p-8 text-center space-y-4">
              <span className="w-14 h-14 rounded-full bg-ember-100 text-ember-500 flex items-center justify-center mx-auto">
                <AlertTriangle size={24} />
              </span>
              <h1 className="text-xl font-bold text-stone-900">
                {fallbackStrings.menu_not_found_title}
              </h1>
              <p className="text-sm text-stone-500 leading-relaxed">
                {fallbackStrings.menu_not_found_body}
              </p>
              <Link
                href="/"
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-ember-500 text-white text-sm hover:bg-ember-600 transition"
              >
                {fallbackStrings.common_back_home}
                {/* "Back to home" points back: `ArrowRight` in RTL, `ArrowLeft` in LTR. */}
                {fallbackDir === "rtl" ? (
                  <ArrowRight size={16} />
                ) : (
                  <ArrowLeft size={16} />
                )}
              </Link>
            </div>
          </div>
        </PublicStringsProvider>
      );
    }

    return (
      <PublicStringsProvider lang={fallbackLang}>
        <div
          className="min-h-dvh flex items-center justify-center p-4 bg-zinc-950"
          dir={fallbackDir}
        >
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-800 shadow-lg p-8 text-center space-y-4">
            <span className="w-14 h-14 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center mx-auto">
              <WifiOff size={24} />
            </span>
            <h1 className="text-xl font-bold text-white">
              {fallbackStrings.menu_error_title}
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {fallbackStrings.menu_error_body}
            </p>
            <Link
              href={`/menu/${encodeURIComponent(slug)}${wanted ? `?lang=${encodeURIComponent(wanted)}` : ""}`}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-amber-400 text-zinc-950 text-sm font-semibold hover:bg-amber-300 transition"
            >
              {fallbackStrings.common_retry}
            </Link>
          </div>
        </div>
      </PublicStringsProvider>
    );
  }

  const menu = result.menu;
  const lang = menu.lang || menu.defaultLanguage || DEFAULT_MENU_LANGUAGE;
  const dir = languageDir(lang);

  /*
   * One provider for the whole page. `dir` is set here from the resolved menu
   * language — the themes must not override it, or an English menu renders RTL.
   * The provider is a client component wrapping server-rendered children, which
   * is why the themes can read it during SSR and on hydration alike.
   */
  return (
    <PublicStringsProvider lang={lang}>
      <div dir={dir}>
        <PublicMenuClient menu={menu} slug={slug} />
      </div>
    </PublicStringsProvider>
  );
}
