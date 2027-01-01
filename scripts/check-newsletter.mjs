/**
 * Runner for scripts/check-newsletter.ts.
 *
 *   node scripts/check-newsletter.mjs
 *
 * The checks themselves live in the .ts file; this only gets them running.
 * Node's `--experimental-strip-types` strips the types but keeps Node's own
 * resolver, which does not resolve the extensionless relative imports the
 * newsletter lib uses (`./brand-email`) — Vite does, which is why the site
 * builds. esbuild bundles the entry and everything it imports into one ESM
 * file in the scratch dir, which plain Node can then run.
 */
import { rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(tmpdir(), `check-newsletter.${process.pid}.mjs`);

await esbuild.build({
  entryPoints: [join(ROOT, "scripts/check-newsletter.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: out,
  logLevel: "error",
  // strings.ts reads import.meta.env.PUBLIC_SITE_ORIGIN, which exists under
  // Vite but not in plain Node. An empty object lets its own fallback apply.
  define: { "import.meta.env": "{}" },
  // Bundled as a Node built-in rather than resolved; the checks use it as an
  // in-memory SQLite to run the real queries.
  external: ["node:sqlite"],
});

try {
  await import(pathToFileURL(out).href);
} finally {
  rmSync(out, { force: true });
}
