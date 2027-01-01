import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output for a minimal production Docker image.
  // Dev (`next dev`) and `next start` behavior is unchanged.
  output: "standalone",
  // Signup is the phone + OTP flow on `/login`, so the old standalone form is
  // gone. The redirect keeps bookmarks and outbound links working instead of
  // 404ing (a page-level `redirect()` stays client-side for a static route).
  async redirects() {
    return [{ source: "/register", destination: "/login", permanent: false }];
  },
  // Sensitive token/personal paths: never cache, and keep crawlers out of
  // the index independently of robots. Referrer-Policy is deliberately NOT
  // set here: the edge Nginx already sends `strict-origin-when-cross-origin`
  // on every response (which strips token paths cross-origin), and two
  // Referrer-Policy fields on one response have unspecified precedence.
  async headers() {
    const sensitiveHeaders = [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];
    return [
      "/order/track/:id",
      "/complaint/:token",
      "/subscription/callback",
      "/menu/:slug/checkout",
      "/menu/:slug/complaint",
    ].map((source) => ({ source, headers: sensitiveHeaders }));
  },
  images: {
    // Dev uploads are absolute (`http://localhost:5000/uploads/...`);
    // behind Nginx they are relative (`/api/uploads/...`) and need no entry.
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
        port: "5000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "127.0.0.1",
        port: "5000",
        pathname: "/uploads/**",
      },
    ],
  },
};

export default nextConfig;
