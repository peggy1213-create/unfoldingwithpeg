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

            if (collection === "posts" && lang) {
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

        if (errors.length > 0) {
          const message =
            `Translation problem(s) — every translationKey must exist in ` +
            `both zh-TW and en, and \`newsletter: true\` / ` +
            `\`newsletterSendAt\` must be set on both or neither:\n` +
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
