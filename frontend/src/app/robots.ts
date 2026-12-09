import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/dashboard/", "/demo/"] }],
    sitemap: "https://avyd.ir/sitemap.xml",
  };
}
