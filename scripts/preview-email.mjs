/**
 * Render newsletter emails to HTML files you can open in a browser.
 *
 *   npm run build                                  # bodies are built, not rendered live
 *   node scripts/preview-email.mjs                 # list what is available
 *   node scripts/preview-email.mjs <translationKey>
 *   node scripts/preview-email.mjs --confirm       # the double opt-in email
 *
 * Writes to preview/ (gitignored). Open the files directly, or drop one into
 * a real inbox to check it in an actual client — a browser is a generous
 * renderer and Outlook is not.
 *
 * WHY IT NEEDS A BUILD FIRST
 * --------------------------
 * Issue bodies are generated at build time into
 * dist/client/newsletter/email/<key>.<lang>.json, not rendered on demand —
 * see the README. This script reads those, then applies exactly the same
 * `personalize()` the sender applies per recipient, so what you see here is
 * byte-for-byte what a subscriber receives, apart from the token.
 *
 * It bundles the templates module through esbuild rather than importing it
 * directly, because those modules use extensionless relative imports that
 * Vite resolves and plain Node does not.
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BODIES = join(ROOT, "dist/client/newsletter/email");
const OUT = join(ROOT, "preview");

// A realistic-looking token so the footer links render at full length. Not a
// real one: nothing here touches the database.
const SAMPLE_TOKEN = "Kx7mQp2vR9tL4wZ8nB3cY6hJ1sD5fG0aT2uE7iO4kM";

const args = process.argv.slice(2);
const wantConfirm = args.includes("--confirm");
const key = args.find((a) => !a.startsWith("--"));

// --- Bundle the template helpers so Node can import them ------------------
const tmp = join(ROOT, "node_modules/.cache/newsletter-preview.mjs");
mkdirSync(dirname(tmp), { recursive: true });
await esbuild.build({
  entryPoints: [join(ROOT, "src/lib/newsletter/templates.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: tmp,
  logLevel: "error",
});
const { personalize, renderConfirmationEmail } = await import(
  pathToFileURL(tmp).href
);
rmSync(tmp, { force: true });

mkdirSync(OUT, { recursive: true });

// --- Confirmation email ----------------------------------------------------
if (wantConfirm) {
  for (const lang of ["zh-TW", "en"]) {
    const mail = renderConfirmationEmail(lang, SAMPLE_TOKEN);
    writeFileSync(join(OUT, `confirm.${lang}.html`), mail.html);
    writeFileSync(join(OUT, `confirm.${lang}.txt`), mail.text);
    console.log(`confirm.${lang}  subject: ${mail.subject}`);
  }
  console.log(`\nWrote to ${OUT}/`);
  process.exit(0);
}

// --- Issue bodies ----------------------------------------------------------
let available;
try {
  available = readdirSync(BODIES).filter((f) => f.endsWith(".json"));
} catch {
  console.error(
    `No built email bodies at ${BODIES}\n` +
      `Run \`npm run build\` first — issue bodies are generated at build time.`,
  );
  process.exit(1);
}

if (available.length === 0) {
  console.error(
    "No newsletter issues are published.\n" +
      "Mark a post with `newsletter: true`, or add an entry under " +
      "src/content/issues/, then rebuild.",
  );
  process.exit(1);
}

const keys = [...new Set(available.map((f) => f.replace(/\.(zh-TW|en)\.json$/, "")))];

if (!key) {
  console.log("Available issues:\n");
  for (const k of keys) {
    const langs = ["zh-TW", "en"].filter((l) => available.includes(`${k}.${l}.json`));
    console.log(`  ${k}  [${langs.join(", ")}]`);
  }
  console.log(`\nnode scripts/preview-email.mjs ${keys[0]}`);
  console.log("node scripts/preview-email.mjs --confirm");
  process.exit(0);
}

if (!keys.includes(key)) {
  console.error(`No issue "${key}". Available: ${keys.join(", ")}`);
  process.exit(1);
}

for (const lang of ["zh-TW", "en"]) {
  const file = join(BODIES, `${key}.${lang}.json`);
  let body;
  try {
    body = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    console.log(`${lang.padEnd(6)} — not published in this language, skipped`);
    continue;
  }

  // Exactly what src/lib/newsletter/tick.ts does for each recipient.
  const { html, text } = personalize(
    { html: body.html, text: body.text },
    lang,
    SAMPLE_TOKEN,
  );

  if (html.includes("{{") || text.includes("{{")) {
    console.warn(`${lang}: ! an unreplaced placeholder remains`);
  }

  writeFileSync(join(OUT, `issue.${key}.${lang}.html`), html);
  writeFileSync(join(OUT, `issue.${key}.${lang}.txt`), text);
  console.log(`${lang.padEnd(6)} subject: ${body.subject}`);
  console.log(`       ${(html.length / 1024).toFixed(1)} KB html, ${(text.length / 1024).toFixed(1)} KB text`);
}

console.log(`\nWrote to ${OUT}/`);
console.log(
  "Gmail clips messages over ~102 KB — keep the HTML comfortably under that.",
);
