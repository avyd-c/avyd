import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://avyd.ir";
  const pages = ["", "/features", "/pricing", "/about", "/contact", "/login"];
  const now = new Date();
  return pages.map((p) => ({
    url: `${base}${p === "" ? "/" : p}`,
    lastModified: now,
    changeFrequency: p === "" ? "weekly" : "monthly",
    priority: p === "" ? 1 : p === "/features" || p === "/pricing" ? 0.9 : 0.7,
  }));
}
