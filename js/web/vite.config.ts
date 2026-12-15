import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths so the build works on GitHub Pages under /lifeboat/.
  base: "./",
  server: { fs: { allow: ["../.."] } },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
