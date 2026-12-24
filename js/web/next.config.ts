import { resolve } from "node:path";
import type { NextConfig } from "next";

// GitHub Pages serves the site under /lifeboat; locally it lives at the root.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const config: NextConfig = {
  // A static site: every page is plain HTML + JS, talking to Stellar testnet from the browser.
  output: "export",
  trailingSlash: true,
  basePath,
  images: { unoptimized: true },
  // The pages import the SDK (../src) and the deployment record (../../deployments).
  outputFileTracingRoot: resolve(import.meta.dirname, "../.."),
  // The SDK is also run directly by Node (`npm run demo`), so its imports name `./x.js` for
  // `./x.ts` (NodeNext). Webpack maps that; Turbopack can't yet, hence `--webpack` in package.json.
  webpack: (cfg) => {
    cfg.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return cfg;
  },
};

export default config;
