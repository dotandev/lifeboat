/**
 * Where the site is served from: "" locally, "/lifeboat" on GitHub Pages. Plain <a> links need
 * it spelled out; Next's own <Link> adds it by itself.
 */
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
