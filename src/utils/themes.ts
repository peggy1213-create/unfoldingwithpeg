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
 * Display names and, for the theme's own page, a one-line description of what
 * sits under it. Themes are slugs, but the map draws them as labelled nodes
 * and each has a page of its own, so both need real text in both languages —
 * unlike tags, which are shown raw as "#slug".
 *
 * `test` is the boundary question used when deciding a post's themes: it is
 * editorial guidance for whoever is tagging, and is never rendered.
 */
export const THEMES: Record<
  Theme,
  {
    "zh-TW": string;
    en: string;
    blurb: { "zh-TW": string; en: string };
    test: string;
  }
> = {
  "behavior-change": {
    "zh-TW": "行為改變",
    en: "Behavior change",
    blurb: {
      "zh-TW": "學了之後，行為到底有沒有改變。關於知道與做到之間的那段距離。",
      en: "Whether anything actually changes after the learning. Posts about the distance between knowing and doing.",
    },
    test: "Is the subject the gap between knowing and doing?",
  },
  "learning-design": {
    "zh-TW": "學習設計",
    en: "Learning design",
    blurb: {
      "zh-TW": "怎麼設計一段別人會走過去的學習經驗：結構、移轉、課後跟進。",
      en: "Designing an experience someone will go through: structure, transfer, and what happens after the room empties.",
    },
    test: "Am I designing something someone will go through?",
  },
  "coaching-mentoring": {
    "zh-TW": "教練與導師",
    en: "Coaching & mentoring",
    blurb: {
      "zh-TW": "一對一的發展關係，教練與導師怎麼幫一個人長出判斷力。",
      en: "The developmental one-to-one: how coaches and mentors grow another person's judgment.",
    },
    test: "Is a more experienced person developing a less experienced one?",
  },
  facilitation: {
    "zh-TW": "引導",
    en: "Facilitation",
    blurb: {
      "zh-TW": "在現場帶一群人的功夫：流程、提問、團體動力。",
      en: "The craft of holding a room: process, questions, and group dynamics in real time.",
    },
    test: "Is the subject what the facilitator does live, in the room?",
  },
  "peer-learning": {
    "zh-TW": "同儕學習",
    en: "Peer learning",
    blurb: {
      "zh-TW": "向同儕學習，以及讓學習發生的社群與結構。",
      en: "Learning from equals, and the social structures that make it happen.",
    },
    test: "Does the learning come from peers rather than an expert?",
  },
  "personal-growth": {
    "zh-TW": "個人成長",
    en: "Personal growth",
    blurb: {
      "zh-TW": "個人的能動性：目標、習慣、自我效能感與動機。",
      en: "Individual agency: goals, habits, self-efficacy and motivation.",
    },
    test: "Is the reader the learner here?",
  },
  "ai-and-learning": {
    "zh-TW": "AI 與學習",
    en: "AI & learning",
    blurb: {
      "zh-TW": "AI 怎麼改變我們學習、工作與養成判斷力的方式。",
      en: "What AI changes about how we learn, work and build judgment.",
    },
    test: "Is AI the condition the learning happens in?",
  },
  "ai-industry": {
    "zh-TW": "AI 產業",
    en: "AI industry",
    blurb: {
      "zh-TW": "AI 這個產業本身：實驗室、政策、模型競賽與安全之爭。",
      en: "The field itself: labs, policy, the model race and the fights about safety.",
    },
    test: "Is this about the field itself — labs, policy, model races?",
  },
  "building-in-public": {
    "zh-TW": "公開打造",
    en: "Building in public",
    blurb: {
      "zh-TW": "自己動手做東西的過程：技術選擇、這個網站，以及非技術背景創業者的視角。",
      en: "Making things myself: stack choices, this site, and the view from a non-technical founder.",
    },
    test: "Am I the one building it?",
  },
  "product-and-startup": {
    "zh-TW": "產品與創業",
    en: "Product & startup",
    blurb: {
      "zh-TW": "把產品做成一門生意：策略、定位、成長與創業現場。",
      en: "Building the product as a business: strategy, positioning, growth and the startup itself.",
    },
    test: "Is this about building the product as a business?",
  },
};

/** Display name of a theme in the given language. */
export function themeLabel(theme: Theme, lang: "zh-TW" | "en"): string {
  return THEMES[theme]?.[lang] ?? theme;
}

/** One-line description of a theme, for its own page. */
export function themeBlurb(theme: Theme, lang: "zh-TW" | "en"): string {
  return THEMES[theme]?.blurb[lang] ?? "";
}

/** Whether a string is one of the themes in the vocabulary. */
export function isTheme(value: string): value is Theme {
  return value in THEMES;
}
