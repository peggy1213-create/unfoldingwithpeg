import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Content collections checked for translation pairing. Both use the same
 * `<slug>.<lang>.md` + `translationKey` convention, so one walk covers both.
 * Keys are namespaced per collection in the maps below, because a post and an
 * issue may legitimately reuse the same key string without being a pair.
 */
const COLLECTION_DIRS = {
  posts: fileURLToPath(new URL("../src/content/posts", import.meta.url)),
  issues: fileURLToPath(new URL("../src/content/issues", import.meta.url)),
};

/** Recursively collect every .md file under `dir`. Missing dir -> no files. */
function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

/** Pull a scalar frontmatter value out of the leading `---` block. */
function frontmatterValue(source, key) {
  const fm = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return undefined;
  const line = fm[1]
    .split(/\r?\n/)
    .find((l) => new RegExp(`^${key}\\s*:`).test(l.trim()));
  if (!line) return undefined;
  return line
    .slice(line.indexOf(":") + 1)
    .trim()
    .replace(/^["']|["']$/g, "");
}

/**
 * Pull a frontmatter *list* value out of the leading `---` block, in either
 * YAML spelling:
 *
 *   themes: ["a", "b"]      (inline flow sequence — what the posts use)
 *   themes:
 *     - a
 *     - b                   (block sequence)
 *
 * Returns undefined when the key is absent, or an array of unquoted strings.
 * Deliberately a small hand parser rather than a YAML dependency: this runs at
 * `astro:build:start`, before the content layer has parsed anything, and it
 * only ever reads flat lists of slugs.
 */
function frontmatterList(source, key) {
  const fm = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return undefined;
  const lines = fm[1].split(/\r?\n/);
  const at = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l.trim()));
  if (at === -1) return undefined;

  const clean = (v) => v.trim().replace(/^["']|["']$/g, "");
  const rest = lines[at].slice(lines[at].indexOf(":") + 1).trim();

  if (rest.startsWith("[")) {
    return rest
      .replace(/^\[|\]$/g, "")
      .split(",")
      .map(clean)
      .filter(Boolean);
  }

  // Block sequence: consume the "- item" lines that follow.
  const out = [];
  for (const line of lines.slice(at + 1)) {
    const m = line.match(/^\s*-\s*(.+)$/);
    if (!m) break;
    const item = clean(m[1]);
    if (item) out.push(item);
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Astro integration that fails the build when a post declares a
 * `translationKey` but no post in the *other* language shares it. Catches
 * broken translation links (typos, deleted counterparts) before they ship.
 */
export default function validateTranslations() {
  return {
    name: "validate-translations",
    hooks: {
      "astro:build:start": ({ logger }) => {
        // "<collection>:<key>" -> Set<lang>, and -> list of files (for errors)
        const langsByKey = new Map();
        const filesByKey = new Map();
        // "posts:<key>" -> Set<lang> of the files that set `newsletter: true`
        const newsletterLangsByKey = new Map();
        // "<collection>:<key>" -> Map<lang, raw newsletterSendAt string>
        const sendAtByKey = new Map();
        // "posts:<key>" -> Map<lang, sorted theme slugs joined by ", ">
        const themesByKey = new Map();
        // "issues:<key>" -> Map<lang, "true" | "false"> for `emailOnly`
        const emailOnlyByKey = new Map();
        // "issues:<key>" -> Map<lang, sorted tiers joined by ","> for
        // `newsletterTiers` ("" when absent, meaning every tier)
        const tiersByKey = new Map();

        for (const [collection, dir] of Object.entries(COLLECTION_DIRS)) {
          for (const file of walk(dir)) {
            const source = readFileSync(file, "utf8");
            const key = frontmatterValue(source, "translationKey");
            const rel = relative(dir, file).split(sep).join("/");

            // An issue exists only to be sent, and a campaign is keyed on the
            // translation pair, so a missing key is an error rather than the
            // "single-language post" case that `posts` allows.
            if (!key) {
              if (collection === "issues") {
                filesByKey.set(`issues:(missing):${rel}`, [rel]);
                langsByKey.set(`issues:(missing):${rel}`, new Set());
              }
              continue;
            }

            const lang = frontmatterValue(source, "lang");
            const id = `${collection}:${key}`;

            if (!langsByKey.has(id)) {
              langsByKey.set(id, new Set());
              filesByKey.set(id, []);
            }
            if (lang) langsByKey.get(id).add(lang);
            filesByKey.get(id).push(`${collection}/${rel}`);

            // A post opts into the newsletter per file, but a campaign sends
            // the pair. If only one language carries `newsletter: true`, the
            // other language's subscribers silently get nothing for that
            // issue — the sender skips a missing translation rather than
            // falling back. Record the flag so the asymmetry is a build
            // error instead of a quiet half-send.
            // The send time is read per file but acted on per pair, so the
            // two files must agree. Compared as the raw frontmatter string:
            // two spellings of the same instant (a `Z` form and a `+08:00`
            // one) are flagged too, deliberately — they are a sign the files
            // were edited separately, and the cost of being wrong here is an
            // email going out at a time nobody chose.
            if (lang) {
              const sendAt = frontmatterValue(source, "newsletterSendAt");
              if (sendAt) {
                if (!sendAtByKey.has(id)) sendAtByKey.set(id, new Map());
                sendAtByKey.get(id).set(lang, sendAt);
              }
            }

            // Audience and visibility are decided per pair too. A file that says
            // `emailOnly: true` while its translation does not would publish a
            // page for one language only; a file that names tiers while its
            // translation does not would send one language to a different
            // audience. Both are recorded so a mismatch fails the build.
            if (collection === "issues" && lang) {
              if (!emailOnlyByKey.has(id)) emailOnlyByKey.set(id, new Map());
              emailOnlyByKey
                .get(id)
                .set(lang, frontmatterValue(source, "emailOnly") === "true" ? "true" : "false");

              const tiers = frontmatterList(source, "newsletterTiers") ?? [];
              if (!tiersByKey.has(id)) tiersByKey.set(id, new Map());
              tiersByKey
                .get(id)
                .set(lang, [...new Set(tiers.map(Number))].sort((a, b) => a - b).join(","));
            }

            if (collection === "posts" && lang) {
              // A theme is a node on the knowledge map, and the map is built
              // per language from the same pair of files. If the two languages
              // carried different themes, the same article would sit in a
              // different place on the zh-TW map than on the en one. Compared
              // as a sorted set, so order and duplicates don't matter.
              const themes = frontmatterList(source, "themes");
              if (themes) {
                if (!themesByKey.has(id)) themesByKey.set(id, new Map());
                themesByKey.get(id).set(lang, [...new Set(themes)].sort().join(", "));
              }

              if (!newsletterLangsByKey.has(id)) {
                newsletterLangsByKey.set(id, new Set());
              }
              if (frontmatterValue(source, "newsletter") === "true") {
                newsletterLangsByKey.get(id).add(lang);
              }
            }
          }
        }

        const errors = [];
        for (const [id, langs] of langsByKey) {
          if (id.includes(":(missing):")) {
            errors.push(
              `  ${filesByKey.get(id)[0]} is an issue with no translationKey ` +
                `(required on every issue — a campaign sends the pair)`,
            );
            continue;
          }
          if (!(langs.has("zh-TW") && langs.has("en"))) {
            const have = [...langs].join(", ") || "(none)";
            const [collection, key] = id.split(":");
            errors.push(
              `  ${collection} translationKey "${key}" has no counterpart in the ` +
                `other language (languages present: ${have}); ` +
                `files: ${filesByKey.get(id).join(", ")}`,
            );
          }
        }

        for (const [id, flagged] of newsletterLangsByKey) {
          if (flagged.size === 0 || flagged.size === 2) continue;
          const key = id.slice("posts:".length);
          const only = [...flagged][0];
          const missing = only === "en" ? "zh-TW" : "en";
          errors.push(
            `  posts translationKey "${key}" sets \`newsletter: true\` only ` +
              `in ${only} — set it in ${missing} too, or remove it: a campaign ` +
              `sends both languages and the ${missing} list would receive ` +
              `nothing; files: ${filesByKey.get(id).join(", ")}`,
          );
        }

        for (const [id, byLang] of sendAtByKey) {
          const [collection, key] = id.split(":");
          const values = [...new Set(byLang.values())];
          const langs = [...byLang.keys()];

          if (byLang.size === 1) {
            const only = langs[0];
            const missing = only === "en" ? "zh-TW" : "en";
            errors.push(
              `  ${collection} translationKey "${key}" sets ` +
                `\`newsletterSendAt\` only in ${only} — set the same time in ` +
                `${missing} too, or remove it: one campaign sends both ` +
                `languages; files: ${filesByKey.get(id)?.join(", ") ?? "?"}`,
            );
            continue;
          }

          if (values.length > 1) {
            const shown = langs.map((l) => `${l}=${byLang.get(l)}`).join(", ");
            errors.push(
              `  ${collection} translationKey "${key}" has conflicting ` +
                `\`newsletterSendAt\` values (${shown}) — both files must ` +
                `carry the same send time`,
            );
          }
        }

        for (const [id, byLang] of emailOnlyByKey) {
          if (byLang.size === 2 && new Set(byLang.values()).size > 1) {
            const key = id.slice("issues:".length);
            const shown = [...byLang].map(([l, v]) => `${l}=${v}`).join(", ");
            errors.push(
              `  issues translationKey "${key}" has conflicting \`emailOnly\` ` +
                `(${shown}) — both files must agree, or one language is ` +
                `published on the site and the other is not`,
            );
          }
        }

        for (const [id, byLang] of tiersByKey) {
          if (byLang.size === 2 && new Set(byLang.values()).size > 1) {
            const key = id.slice("issues:".length);
            const shown = [...byLang].map(([l, v]) => `${l}=[${v}]`).join(", ");
            errors.push(
              `  issues translationKey "${key}" has conflicting ` +
                `\`newsletterTiers\` (${shown}) — both files must name the ` +
                `same tiers, or neither`,
            );
          }
        }

        for (const [id, byLang] of themesByKey) {
          const key = id.slice("posts:".length);
          const langs = [...byLang.keys()];

          if (byLang.size === 1) {
            const only = langs[0];
            const missing = only === "en" ? "zh-TW" : "en";
            errors.push(
              `  posts translationKey "${key}" sets \`themes\` only in ` +
                `${only} — the ${missing} file must carry the same themes: ` +
                `both languages are drawn on the knowledge map from the same ` +
                `pair; files: ${filesByKey.get(id)?.join(", ") ?? "?"}`,
            );
            continue;
          }

          if (new Set(byLang.values()).size > 1) {
            const shown = langs.map((l) => `${l}=[${byLang.get(l)}]`).join(", ");
            errors.push(
              `  posts translationKey "${key}" has conflicting \`themes\` ` +
                `(${shown}) — both files must carry the same set, or the ` +
                `article sits in a different place on each language's map`,
            );
          }
        }

        if (errors.length > 0) {
          const message =
            `Translation problem(s) — every translationKey must exist in ` +
            `both zh-TW and en, \`themes\` must match across the pair, and ` +
            `\`newsletter: true\` / \`newsletterSendAt\` must be set on both ` +
            `or neither:\n` +
            `${errors.join("\n")}`;
          logger.error(message);
          throw new Error(message);
        }

        logger.info(
          `translationKey check passed (${langsByKey.size} translation pair(s) ` +
            `across posts + issues).`,
        );
      },
    },
  };
}
