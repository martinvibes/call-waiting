import { defineConfig } from "vite";

// Relative paths, so the built page works from any folder on any free host.
export default defineConfig({
  base: "./",
  server: { fs: { allow: [".."] } },
  build: { target: "es2022", assetsInlineLimit: 0, rollupOptions: { input: ["index.html", "docs/index.html"] } },
});
