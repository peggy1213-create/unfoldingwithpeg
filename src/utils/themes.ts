/**
 * Post themes: the curated middle layer between `category` and `tags`.
 *
 * The three layers answer different questions and are deliberately separate:
 *
 *   category  — coarse, 7 fixed values ("AI", "L&D", "Builder"), one per post,
 *               drives the folder, the URL and the accent colour.
 *   themes    — this list, 1–3 per post. A CLOSED vocabulary: adding a theme
 *               means editing this file, which is the point. Because the set
 *               is bounded and every theme recurs, it is what the knowledge
 *               map draws — the graph then stays a constant size as the
 *               archive grows, and its connections get stronger rather than
 *               noisier with every post.
 *   tags      — free, lowercase kebab-case, up to 8 per post. Specifics
 *               ("kirkpatrick", "cloudflare", "mental-contrasting"). These
 *               drive the tag filter and /tag/… pages, where a one-off tag is
 *               useful; they are not graph material, since the vocabulary
 *               grows faster than the archive.
 *
 * So: a tag says what a post mentions, a theme says what a post is about.
 *
 * `THEME_SLUGS` is the single source of truth — src/content.config.ts turns it
 * into the Zod enum that validates every post at build time, so a typo or an
 * invented theme fails the build rather than quietly creating a node.
 *
 * ADDING A THEME: only when a third post needs it and no existing theme fits.
 * A theme used once is a tag wearing the wrong hat — it adds a node to the map
 * without adding a connection.
 */

export const THEME_SLUGS = [
  "behavior-change",
  "learning-design",
  "coaching-mentoring",
  "facilitation",
  "peer-learning",
  "personal-growth",
  "ai-and-learning",
  "ai-industry",
  "building-in-public",
  "product-and-startup",
] as const;

export type Theme = (typeof THEME_SLUGS)[number];

/**
 * Display names. Themes are slugs, but the map draws them as labelled nodes,
 * so each needs real text in both languages — unlike tags, which are shown
 * raw as "#slug".
 *
 * `test` is the boundary question used when tagging a post: it is editorial
 * guidance, not shipped to the browser.
 */
export const THEMES: Record<
  Theme,
  { "zh-TW": string; en: string; test: string }
> = {
  "behavior-change": {
    "zh-TW": "行為改變",
    en: "Behavior change",
    test: "Is the subject the gap between knowing and doing?",
  },
  "learning-design": {
    "zh-TW": "學習設計",
    en: "Learning design",
    test: "Am I designing something someone will go through?",
  },
  "coaching-mentoring": {
    "zh-TW": "教練與導師",
    en: "Coaching & mentoring",
    test: "Is a more experienced person developing a less experienced one?",
  },
  facilitation: {
    "zh-TW": "引導",
    en: "Facilitation",
    test: "Is the subject what the facilitator does live, in the room?",
  },
  "peer-learning": {
    "zh-TW": "同儕學習",
    en: "Peer learning",
    test: "Does the learning come from peers rather than an expert?",
  },
  "personal-growth": {
    "zh-TW": "個人成長",
    en: "Personal growth",
    test: "Is the reader the learner here?",
  },
  "ai-and-learning": {
    "zh-TW": "AI 與學習",
    en: "AI & learning",
    test: "Is AI the condition the learning happens in?",
  },
  "ai-industry": {
    "zh-TW": "AI 產業",
    en: "AI industry",
    test: "Is this about the field itself — labs, policy, model races?",
  },
  "building-in-public": {
    "zh-TW": "公開打造",
    en: "Building in public",
    test: "Am I the one building it?",
  },
  "product-and-startup": {
    "zh-TW": "產品與創業",
    en: "Product & startup",
    test: "Is this about building the product as a business?",
  },
};

/** Display name of a theme in the given language. */
export function themeLabel(theme: Theme, lang: "zh-TW" | "en"): string {
  return THEMES[theme]?.[lang] ?? theme;
}
