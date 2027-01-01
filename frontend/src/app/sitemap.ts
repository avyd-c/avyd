import type { MetadataRoute } from "next";
import { helpSitemapPaths } from "@/features/help/registry";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://avyd.ir";
  const pages = ["", "/features", "/pricing", "/about", "/contact", "/login"];
  const now = new Date();
  // Help center: home (0.8) + published articles (0.7), monthly. Drafts never
  // appear — the registry helper only returns published paths.
  const helpPages = helpSitemapPaths().map((p) => ({
    url: `${base}${p}`,
    lastModified: now,
    changeFrequency: "monthly" as const,
    priority: p === "/help" ? 0.8 : 0.7,
  }));
  return [
    ...pages.map((p) => ({
      url: `${base}${p === "" ? "/" : p}`,
      lastModified: now,
      changeFrequency: p === "" ? ("weekly" as const) : ("monthly" as const),
      priority: p === "" ? 1 : p === "/features" || p === "/pricing" ? 0.9 : 0.7,
    })),
    ...helpPages,
  ];
}
