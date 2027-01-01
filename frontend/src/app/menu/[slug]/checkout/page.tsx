import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  noindexMetadata,
  OG_IMAGES,
  SITE_NAME,
} from "@/features/seo/policy";
import { getPublicMenuCached } from "@/libs/public-menu";
import { DEFAULT_MENU_THEME } from "@/features/menu/themes";
import { languageDir, DEFAULT_MENU_LANGUAGE } from "@/features/menu/languages";
import { publicStrings } from "@/features/i18n/public-strings";
import { PublicStringsProvider } from "@/features/i18n/public-strings-context";
import { OrderThemeShell, orderThemeTokens } from "@/features/order/theme";
import CheckoutClient from "./CheckoutClient";

/*
 * Server-rendered checkout shell. The menu (and therefore the theme) is
 * fetched on the server, so the themed shell paints on first paint with no
 * client-side loading flash. The form itself hydrates inside `CheckoutClient`.
 */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string; table?: string }>;
};

function requestedLang(searchLang: string | undefined): string | undefined {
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
  // Same boundary rule as the menu page: "not-found" is owned by
  // [slug]/not-found.tsx (plus Next's automatic 404 noindex) — a checkout
  // layout carrying robots here would duplicate that directive on the
  // boundary, so this generateMetadata is the page's only robots source.
  // follow stays false here and in the X-Robots-Tag header: layers agree.
  if (!result.ok) {
    return result.reason === "not-found" ? {} : noindexMetadata({ follow: false });
  }
  const description = result.menu.description?.trim()
    ? result.menu.description
    : undefined;
  return {
    ...noindexMetadata({
      title: result.menu.name,
      ...(description ? { description } : {}),
      follow: false,
    }),
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      images: OG_IMAGES,
      title: result.menu.name,
      ...(description ? { description } : {}),
      url: `/menu/${slug}/checkout`,
    },
    twitter: {
      card: "summary_large_image",
      title: result.menu.name,
      ...(description ? { description } : {}),
      images: OG_IMAGES.map((image) => image.url),
    },
  };
}

export default async function CheckoutPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const { lang: searchLang, table: searchTable } = await searchParams;
  const wanted = requestedLang(searchLang);
  const initialTable =
    typeof searchTable === "string" && searchTable.trim()
      ? searchTable.trim()
      : undefined;

  const result = await getPublicMenuCached(slug, wanted);

  // Before the menu is loaded there is nothing to follow yet, so the shell
  // starts on the default theme.
  const fallbackLang = wanted ?? DEFAULT_MENU_LANGUAGE;
  const fallbackStrings = publicStrings(fallbackLang);
  const fallbackDir = languageDir(fallbackLang);
  const fallbackTheme = DEFAULT_MENU_THEME;
  const fallbackTokens = orderThemeTokens(fallbackTheme);

  if (!result.ok) {
    // Real 404: the [slug]/not-found.tsx boundary serves this branch.
    if (result.reason === "not-found") notFound();

    return (
      <OrderThemeShell theme={fallbackTheme}>
        <div
          dir={fallbackDir}
          className="min-h-dvh flex items-center justify-center p-4"
        >
          <div
            className={`w-full max-w-md rounded-2xl ${fallbackTokens.surface} border ${fallbackTokens.surfaceBorder} shadow-lg p-8 text-center space-y-4`}
          >
            <h1 className={`text-xl font-bold ${fallbackTokens.heading}`}>
              {fallbackStrings.menu_error_title}
            </h1>
            <Link
              href={`/menu/${encodeURIComponent(slug)}/checkout${wanted ? `?lang=${encodeURIComponent(wanted)}` : ""}${initialTable ? `${wanted ? "&" : "?"}table=${encodeURIComponent(initialTable)}` : ""}`}
              className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl ${fallbackTokens.accentSolid} text-sm transition`}
            >
              {fallbackStrings.common_retry}
            </Link>
          </div>
        </div>
      </OrderThemeShell>
    );
  }

  const menu = result.menu;
  const lang = menu.lang || menu.defaultLanguage || DEFAULT_MENU_LANGUAGE;

  // One provider for the whole checkout: `CheckoutClient` reads `lang`, `dir`
  // and every string from `usePublicStrings()`, so the form renders in the
  // menu's language with no hardcoded `dir` and no direct `publicStrings()`.
  return (
    <PublicStringsProvider lang={lang}>
      <CheckoutClient menu={menu} slug={slug} initialTable={initialTable} />
    </PublicStringsProvider>
  );
}
