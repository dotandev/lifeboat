import { resolve } from "node:path";
import { defineConfig } from "vite";

const page = (name: string) => resolve(import.meta.dirname, `${name}.html`);

export default defineConfig({
  // Relative asset paths so the build works on GitHub Pages under /lifeboat/.
  base: "./",
  server: { fs: { allow: ["../.."] } },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        index: page("index"),
        try: page("try"),
        story: page("story"),
        family: page("family"),
        tech: page("tech"),
      },
    },
  },
});
