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
