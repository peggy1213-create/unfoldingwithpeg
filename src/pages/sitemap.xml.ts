import type { APIRoute } from "astro";
import {
  getPostsByLang,
  getCategoryGroups,
  getThemeGroups,
  getTranslation,
  postSlug,
  type Lang,
} from "../utils/i18n";
import { getIssueEntries } from "../utils/newsletter";
import { NEWSLETTER_PUBLIC } from "../utils/flags";
import { TERMS_READY } from "../data/terms";

// Prerendered at build time so it ships as a static /sitemap.xml asset.
export const prerender = true;

const ORIGIN = "https://studiounfolding.cc";

interface Entry {
  path: string; // root-relative, e.g. "/about/"
  lastmod?: string; // ISO date
  alternates?: { hreflang: string; path: string }[];
}

const HREFLANG: Record<Lang, string> = { "zh-TW": "zh-Hant-TW", en: "en" };

function abs(path: string): string {
  return ORIGIN + path;
}

export const GET: APIRoute = async () => {
  const entries: Entry[] = [];

  // Which themes have posts in each language, so a theme page is only given
  // an hreflang pair when its counterpart actually exists — a post may be
  // written in one language only, and then so is its theme page.
  const themesByLang = {
    "zh-TW": await getThemeGroups("zh-TW"),
    en: await getThemeGroups("en"),
  } satisfies Record<Lang, Awaited<ReturnType<typeof getThemeGroups>>>;

  // --- Static pages present in both languages, as hreflang-linked pairs. ---
  const bilingualPairs: [string, string][] = [
    ["/", "/en/"],
    ["/about/", "/en/about/"],
    ["/posts/", "/en/posts/"],
    // The newsletter pages are noindex until NEWSLETTER_PUBLIC, so listing
    // them would contradict the page's own robots meta. Privacy goes with
    // them: while the newsletter is hidden, nothing links to it.
    ...(NEWSLETTER_PUBLIC
      ? [
          ["/newsletter/", "/en/newsletter/"],
          ["/privacy/", "/en/privacy/"],
        ]
      : []),
    // noindex until every fact in src/data/terms.ts is decided.
    ...(TERMS_READY ? [["/terms/", "/en/terms/"] as [string, string]] : []),
  ];
  for (const [zh, en] of bilingualPairs) {
    const alternates = [
      { hreflang: "zh-Hant-TW", path: zh },
      { hreflang: "en", path: en },
      { hreflang: "x-default", path: zh },
    ];
    entries.push({ path: zh, alternates });
    entries.push({ path: en, alternates });
  }

  // --- Blog posts (both languages), with hreflang alternates when a
  //     translated counterpart exists. ---
  for (const lang of ["zh-TW", "en"] as Lang[]) {
    const prefix = lang === "en" ? "/en" : "";
    for (const post of await getPostsByLang(lang)) {
      const path = `${prefix}/posts/${postSlug(post)}/`;
      const translation = await getTranslation(post);
      const alternates = translation
        ? [
            {
              hreflang: HREFLANG[lang],
              path,
            },
            {
              hreflang: HREFLANG[translation.data.lang],
              path: `${translation.data.lang === "en" ? "/en" : ""}/posts/${postSlug(
                translation,
              )}/`,
            },
          ]
        : undefined;
      entries.push({
        path,
        lastmod: post.data.updatedAt.toISOString(),
        alternates,
      });
    }

    // Category index pages that actually have posts in this language.
    //
    // Tag pages are deliberately NOT listed. They outnumbered every other URL
    // here two to one (66 of 92), most listing a single post, so Google spent
    // its crawl on near-duplicate listings and parked them as "crawled -
    // currently not indexed". They now render `robots: noindex, follow`
    // instead: still linked and still crawled through to the posts, just not
    // advertised as content worth indexing.
    for (const group of await getCategoryGroups(lang)) {
      entries.push({ path: `${prefix}/category/${group.slug}/` });
    }

    // Theme index pages. Listed, unlike tag pages: there are at most ten per
    // language rather than dozens, each gathers several posts under a
    // description of its own, and they are the pages the knowledge map points
    // at — so they are the grouping worth having indexed.
    const other: Lang = lang === "en" ? "zh-TW" : "en";
    const inOther = new Set(themesByLang[other].map((g) => g.theme));
    for (const group of themesByLang[lang]) {
      const path = `${prefix}/theme/${group.theme}/`;
      entries.push({
        path,
        alternates: inOther.has(group.theme)
          ? [
              { hreflang: "zh-Hant-TW", path: `/theme/${group.theme}/` },
              { hreflang: "en", path: `/en/theme/${group.theme}/` },
              { hreflang: "x-default", path: `/theme/${group.theme}/` },
            ]
          : undefined,
      });
    }

    // Newsletter issues from the `issues` collection, which have pages of
    // their own at /newsletter/<slug>/. Posts marked `newsletter: true` are
    // NOT listed again here — they are already above under /posts/, and one
    // canonical URL per piece is the point.
    //
    // The hreflang pair is unconditional, unlike posts: the `issues` schema
    // requires a translationKey and validate-translations fails the build
    // unless both languages exist, so a counterpart is guaranteed.
    for (const issue of NEWSLETTER_PUBLIC ? await getIssueEntries(lang) : []) {
      entries.push({
        path: issue.href,
        lastmod: issue.updatedAt.toISOString(),
        alternates: [
          { hreflang: "zh-Hant-TW", path: `/newsletter/${issue.slug}/` },
          { hreflang: "en", path: `/en/newsletter/${issue.slug}/` },
          { hreflang: "x-default", path: `/newsletter/${issue.slug}/` },
        ],
      });
    }
  }

  const xmlEntries = entries
    .map((e) => {
      const links = (e.alternates ?? [])
        .map(
          (a) =>
            `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${abs(
              a.path,
            )}" />`,
        )
        .join("\n");
      return [
        "  <url>",
        `    <loc>${abs(e.path)}</loc>`,
        e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
        links || null,
        "  </url>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${xmlEntries}
</urlset>
`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
