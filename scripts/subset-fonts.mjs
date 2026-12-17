// Subsets the self-hosted "Swei Spring CJK TC" fonts down to the characters
// this site actually uses, so the published fonts stay small as content
// changes instead of shipping the full ~6MB/font CJK character set.
//
// Source (full, unsubsetted) fonts live in fonts-source/ and are not
// published. This script scans the site's own content, builds the set of
// characters in use, and writes the subsetted result to public/fonts/ —
// which IS published. Runs automatically before `build` and `deploy`
// (see package.json).
import { readFile, writeFile } from "node:fs/promises";
import { glob } from "node:fs/promises";
import subsetFont from "subset-font";

const CONTENT_GLOBS = [
  "src/**/*.astro",
  "src/**/*.md",
  "src/**/*.mdx",
  "src/**/*.ts",
  "src/**/*.tsx",
  "public/data/*.json",
];

const FONTS = [
  { source: "fonts-source/SweiSpringCJKtc-Regular.woff2", output: "public/fonts/SweiSpringCJKtc-Regular.woff2" },
  { source: "fonts-source/SweiSpringCJKtc-Bold.woff2", output: "public/fonts/SweiSpringCJKtc-Bold.woff2" },
];

async function collectCharacters() {
  const chars = new Set();
  for (const pattern of CONTENT_GLOBS) {
    for await (const path of glob(pattern)) {
      const text = await readFile(path, "utf-8");
      for (const ch of text) chars.add(ch);
    }
  }
  return chars;
}

const chars = await collectCharacters();
// Always keep basic ASCII (letters/digits/punctuation) even if a scan ever
// came back thin, so labels and future short strings never go glyph-less.
for (let code = 0x20; code <= 0x7e; code++) chars.add(String.fromCharCode(code));
const text = [...chars].join("");

console.log(`[subset-fonts] ${chars.size} unique characters found across site content`);

for (const { source, output } of FONTS) {
  const input = await readFile(source);
  const subsetted = await subsetFont(input, text, { targetFormat: "woff2" });
  await writeFile(output, subsetted);
  console.log(
    `[subset-fonts] ${source} -> ${output}: ${(input.length / 1024 / 1024).toFixed(2)}MB -> ${(subsetted.length / 1024).toFixed(1)}KB`,
  );
}
