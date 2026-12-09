import { getCollection, type CollectionEntry } from "astro:content";
import type { Theme } from "./themes";

export type Lang = "zh-TW" | "en";
export type Post = CollectionEntry<"posts">;

/**
 * Clean URL slug for a post, i.e. the filename with the folder prefix and the
 * `.<lang>` suffix stripped: "tech/why-astro.zh-tw" → "why-astro".
 */
export function postSlug(post: Post): string {
  const base = post.id.split("/").pop() ?? post.id;
  return base.replace(/\.(zh-tw|en)$/i, "");
}

/**
 * Whether a post is publicly visible: not a draft, and its `publishedAt` has
 * arrived.
 *
 * The future-date check is what makes scheduled publishing work. A finished
 * post can be merged to `main` with `draft: false` and a `publishedAt` a few
 * days out; it stays invisible until a build runs after that moment. Because
 * the public routes are prerendered (`prerender = true`), that build is what
 * actually puts the post live — `.github/workflows/deploy.yml` runs one at
 * three fixed times a day for exactly this purpose. See README.
 *
 * `Date.now()` is read per call and deliberately NOT hoisted into a
 * module-level constant. Prerendering runs inside workerd, whose clock only
 * advances on I/O: in module scope no I/O has happened yet, so `Date.now()`
 * there returns 0 and every post looks unpublished — which silently empties
 * the whole site (no post, category or tag pages, empty RSS and sitemap).
 *
 * The dev server deliberately ignores the date so a scheduled post can be
 * previewed locally without editing its date — an edit that, left in place,
 * would publish the post on the next build.
 */
function isLive(post: Post): boolean {
  if (post.data.draft) return false;
  if (import.meta.env.DEV) return true;
  return post.data.publishedAt.getTime() <= Date.now();
}

/** Published posts in the given language, newest first. */
export async function getPostsByLang(lang: Lang): Promise<Post[]> {
  const posts = await getCollection(
    "posts",
    (p) => isLive(p) && p.data.lang === lang,
  );
  return posts.sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );
}

/**
 * The counterpart post in the other language, or null when this post has no
 * translationKey or no published counterpart (a scheduled counterpart does not
 * count). Used by LangSwitcher on post pages so the toggle points at the
 * translated article (and hides otherwise).
 */
export async function getTranslation(post: Post): Promise<Post | null> {
  const key = post.data.translationKey;
  if (!key) return null;

  const other: Lang = post.data.lang === "zh-TW" ? "en" : "zh-TW";
  const matches = await getCollection(
    "posts",
    (p) => isLive(p) && p.data.lang === other && p.data.translationKey === key,
  );
  return matches[0] ?? null;
}

/**
 * Folder slug of a post's category, i.e. the first path segment of its id:
 * "tech/why-astro.zh-tw" → "tech". This is the URL key used by /category/…,
 * distinct from the human display name in `post.data.category` ("Tech").
 */
export function categorySlug(post: Post): string {
  return post.id.split("/")[0];
}

/** Canonical URL of a post's own page, in the post's language. */
export function postHref(post: Post): string {
  return post.data.lang === "en"
    ? `/en/posts/${postSlug(post)}/`
    : `/posts/${postSlug(post)}/`;
}

/** URL of a category index page in the given language. */
export function categoryHref(slug: string, lang: Lang): string {
  return lang === "en" ? `/en/category/${slug}/` : `/category/${slug}/`;
}

/** URL of a tag index page in the given language. */
export function tagHref(tag: string, lang: Lang): string {
  return lang === "en" ? `/en/tag/${tag}/` : `/tag/${tag}/`;
}

/** URL of a theme index page in the given language. */
export function themeHref(theme: Theme, lang: Lang): string {
  return lang === "en" ? `/en/theme/${theme}/` : `/theme/${theme}/`;
}

/** One category's posts (newest first), keyed by folder slug + display name. */
export interface CategoryGroup {
  slug: string; // folder slug, e.g. "l-and-d"
  name: string; // display name, e.g. "L&D"
  posts: Post[]; // newest first
}

/**
 * Published posts in `lang` grouped by category. Posts within a group are
 * newest first; groups are ordered by their most recent post (newest first).
 * Only categories with at least one post appear.
 */
export async function getCategoryGroups(lang: Lang): Promise<CategoryGroup[]> {
  const posts = await getPostsByLang(lang); // already newest first
  const groups = new Map<string, CategoryGroup>();
  for (const post of posts) {
    const slug = categorySlug(post);
    const group = groups.get(slug);
    if (group) {
      group.posts.push(post);
    } else {
      groups.set(slug, { slug, name: post.data.category, posts: [post] });
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.posts[0].data.publishedAt.getTime() -
      a.posts[0].data.publishedAt.getTime(),
  );
}

/**
 * Posts related to `post`, best first, for the "related posts" block.
 *
 * Candidates are all other published posts in the SAME language (its own
 * translation lives in the other language, so it never appears here). Each is
 * scored by topical overlap — every shared theme counts 4, every shared tag 3,
 * a shared category 2 — and ties break by recency. A theme outranks a tag
 * because it says what a post is about rather than what it mentions, and
 * because a tag that duplicated one of its post's themes has been removed:
 * without counting themes, two posts about the same thing can now share
 * nothing. Posts that share nothing still rank (score 0) and
 * are ordered by recency, so the block fills to `limit` as long as that many
 * other posts exist. Returns fewer only when the archive is smaller than that.
 *
 * Runs at build time (post pages are prerendered), so this emits plain internal
 * links with no runtime cost.
 */
export async function getRelatedPosts(
  post: Post,
  limit = 3,
): Promise<Post[]> {
  const pool = await getPostsByLang(post.data.lang); // published, newest first
  const myCategory = categorySlug(post);
  const myTags = new Set(post.data.tags);
  const myThemes = new Set<string>(post.data.themes);

  return pool
    .filter((p) => p.id !== post.id)
    .map((p) => {
      const sharedThemes = p.data.themes.filter((t) => myThemes.has(t)).length;
      const sharedTags = p.data.tags.filter((t) => myTags.has(t)).length;
      const sameCategory = categorySlug(p) === myCategory ? 1 : 0;
      return {
        post: p,
        score: sharedThemes * 4 + sharedTags * 3 + sameCategory * 2,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.post.data.publishedAt.getTime() - a.post.data.publishedAt.getTime(),
    )
    .slice(0, limit)
    .map((s) => s.post);
}

/** One tag's posts (newest first). */
export interface TagGroup {
  tag: string;
  posts: Post[]; // newest first
}

/**
 * Published posts in `lang` grouped by tag (a post appears under each of its
 * tags). Posts within a group are newest first; groups are ordered by tag name.
 * Only tags that appear on at least one post appear.
 */
export async function getTagGroups(lang: Lang): Promise<TagGroup[]> {
  const posts = await getPostsByLang(lang); // already newest first
  const groups = new Map<string, Post[]>();
  for (const post of posts) {
    for (const tag of post.data.tags) {
      const arr = groups.get(tag);
      if (arr) arr.push(post);
      else groups.set(tag, [post]);
    }
  }
  return [...groups.entries()]
    .map(([tag, posts]) => ({ tag, posts }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

/** One theme's posts (newest first). */
export interface ThemeGroup {
  theme: Theme;
  posts: Post[]; // newest first
}

/**
 * Published posts in `lang` grouped by theme (a post appears under each of
 * its 1-3 themes). Posts within a group are newest first; groups are ordered
 * by how many posts carry the theme, then by slug, so the biggest themes come
 * first — unlike tags, which sort alphabetically because their long tail makes
 * a ranked list meaningless.
 *
 * A theme with no posts in this language is left out, so its URL 404s rather
 * than rendering an empty page. That is why the vocabulary in themes.ts can
 * carry a theme (`product-and-startup`) that nothing uses yet.
 */
export async function getThemeGroups(lang: Lang): Promise<ThemeGroup[]> {
  const posts = await getPostsByLang(lang); // already newest first
  const groups = new Map<Theme, Post[]>();
  for (const post of posts) {
    for (const theme of post.data.themes) {
      const arr = groups.get(theme);
      if (arr) arr.push(post);
      else groups.set(theme, [post]);
    }
  }
  return [...groups.entries()]
    .map(([theme, posts]) => ({ theme, posts }))
    .sort((a, b) => b.posts.length - a.posts.length || a.theme.localeCompare(b.theme));
}

/**
 * The themes that most often share a post with this one, strongest first:
 * the same co-occurrence the knowledge map draws as an edge, in a form a
 * theme page (and a reader with no JavaScript) can use.
 */
export function relatedThemes(
  group: ThemeGroup,
  limit = 3,
): { theme: Theme; n: number }[] {
  const counts = new Map<Theme, number>();
  for (const post of group.posts) {
    for (const theme of post.data.themes) {
      if (theme === group.theme) continue;
      counts.set(theme, (counts.get(theme) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([theme, n]) => ({ theme, n }))
    .sort((a, b) => b.n - a.n || a.theme.localeCompare(b.theme))
    .slice(0, limit);
}
