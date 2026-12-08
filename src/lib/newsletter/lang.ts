import type { Lang } from "../../utils/i18n";

/** How `subscribers.lang` was decided. Mirrors the column's enum. */
export type LangSource = "page" | "header" | "default" | "user";

export interface ResolvedLang {
  lang: Lang;
  source: LangSource;
}

/**
 * Decide which language list a signup belongs on, server-side.
 *
 * The form posts a `lang` field, but that field is NOT trusted: it is
 * user-controlled input like any other, and a forged value would silently move
 * someone onto the wrong list. The page the form was submitted from is the
 * real signal, so this reads the Referer path and only falls back to the
 * posted value's shape when there is nothing better.
 *
 * Order:
 *   1. "page"    — Referer path starts with "/en", or doesn't (zh-TW at root).
 *                  This is the site's own routing convention from
 *                  astro.config.mjs, so it is exact rather than a guess.
 *   2. "header"  — Accept-Language, for a submission with no usable Referer
 *                  (a privacy-hardened browser, or a direct API POST).
 *   3. "default" — zh-TW, the site's default locale and the larger audience.
 *
 * A subscriber can always override this on the preferences page, which sets
 * source "user" — the only value that means "they told me".
 */
export function resolveSignupLang(request: Request, origin: string): ResolvedLang {
  const fromPage = langFromReferer(request.headers.get("referer"), origin);
  if (fromPage) return { lang: fromPage, source: "page" };

  const fromHeader = langFromAcceptLanguage(request.headers.get("accept-language"));
  if (fromHeader) return { lang: fromHeader, source: "header" };

  return { lang: "zh-TW", source: "default" };
}

/**
 * Language implied by the page a form was submitted from.
 *
 * Only accepts a Referer on the site's own origin — an off-site Referer tells
 * us nothing about which of *our* pages was used, and honouring it would let
 * any third party pick the list.
 */
export function langFromReferer(
  referer: string | null,
  origin: string,
): Lang | null {
  if (!referer) return null;

  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return null;
  }

  if (url.origin !== origin) return null;

  // "/en" or "/en/..." is the English locale; everything else is zh-TW, which
  // is served without a prefix (prefixDefaultLocale: false).
  return /^\/en(\/|$)/.test(url.pathname) ? "en" : "zh-TW";
}

/**
 * Best language from an Accept-Language header, honouring q-weights.
 *
 * Any `zh*` tag maps to zh-TW: this site's Chinese is Traditional, and a
 * reader sending zh-CN is far better served by Traditional Chinese than by
 * English. Only an explicit English preference ranked above any Chinese one
 * yields "en".
 */
export function langFromAcceptLanguage(header: string | null): Lang | null {
  if (!header) return null;

  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params
        .map((p) => p.trim())
        .find((p) => p.startsWith("q="))
        ?.slice(2);
      const weight = q === undefined ? 1 : Number.parseFloat(q);
      return {
        tag: tag.trim().toLowerCase(),
        q: Number.isFinite(weight) ? weight : 0,
      };
    })
    .filter((e) => e.tag.length > 0 && e.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const { tag } of ranked) {
    if (tag === "*") continue;
    if (tag.startsWith("zh")) return "zh-TW";
    if (tag.startsWith("en")) return "en";
  }
  return null;
}

/** Narrow an untrusted value to a Lang, for the preferences form. */
export function parseLang(value: unknown): Lang | null {
  return value === "zh-TW" || value === "en" ? value : null;
}
