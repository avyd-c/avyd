import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// Admin panel is an internal SPA: no SSR, no SEO.
// dev on :3100 so it never collides with frontend :3000 / backend :5000.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Admin is served from /admin/ behind Nginx (and in local dev from
  // http://localhost:3100/admin/). Keep asset paths under that prefix so
  // a single build works in both environments.
  base: "/admin/",
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  server: {
    port: 3100,
    proxy: {
      // Local dev: /api -> backend, cookies (HttpOnly) pass through.
      "/api": {
        target: "http://localhost:5000",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
  preview: { port: 3100 },
});
