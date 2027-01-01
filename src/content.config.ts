import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
import { THEME_SLUGS } from "./utils/themes";

// Kebab-case, lowercase, no leading/trailing/double dashes (e.g. "learning-design").
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Blog posts, one Markdown file per language:
 *   src/content/posts/<folder-slug>/<slug>.<lang>.md
 *
 * The glob loader derives each entry `id` from its path relative to `base`
 * with the `.md` extension removed, e.g. "tech/why-astro.zh-tw". The clean URL
 * slug and language are recovered from that id / frontmatter in src/utils/i18n.ts.
 */
const posts = defineCollection({
  loader: glob({
    pattern: "**/*.md",
    base: "./src/content/posts",
    // Keep the raw path (minus ".md") as the id, e.g. "tech/why-astro.zh-tw".
    // The default generator slugifies the id and drops the "." before the lang
    // suffix ("why-astroen"), which breaks slug/lang recovery in i18n.ts.
    generateId: ({ entry }) => entry.replace(/\.md$/, ""),
  }),
  schema: z
    .object({
      title: z.string(),
      description: z.string().max(200, "description must be ≤ 200 characters"),
      // Optional one-paragraph "TL;DR" summary shown on the post page between
      // the header and the tags. Distinct from `description` (which is the
      // meta/SEO subtitle); omit it on posts that don't need a summary.
      tldr: z.string().max(400, "tldr must be ≤ 400 characters").optional(),
      category: z.enum([
        "AI",
        "L&D",
        "Builder",
        "Tech",
        "Investment",
        "Politics",
        "Career",
      ]),
      // What the post is ABOUT: 1-3 values from the closed vocabulary in
      // src/utils/themes.ts. This is the layer the knowledge map draws, so the
      // graph stays a bounded size as the archive grows — see the comment at
      // the top of that file for how themes differ from `category` and `tags`.
      // Required on every post, and both language files must carry the same
      // set (enforced by the "validate-translations" integration).
      themes: z
        .array(z.enum(THEME_SLUGS))
        .min(1, "at least 1 theme is required")
        .max(3, "at most 3 themes are allowed (pick what the post is about)")
        .refine((t) => new Set(t).size === t.length, {
          message: "themes must not repeat",
        }),
      // What the post MENTIONS: free specifics, used by the tag filter and
      // /tag/… pages rather than by the map.
      tags: z
        .array(z.string().regex(KEBAB, "tags must be lowercase kebab-case"))
        .min(1, "at least 1 tag is required")
        .max(8, "at most 8 tags are allowed"),
      publishedAt: z.coerce.date(),
      updatedAt: z.coerce.date().optional(),
      draft: z.boolean().default(true),
      lang: z.enum(["zh-TW", "en"]),
      // Shared across the zh-TW and en versions of the same post. Absent when a
      // post exists in only one language. Cross-file consistency (every key has
      // a counterpart in the other language) is enforced at build time by the
      // "validate-translations" integration in astro.config.mjs.
      translationKey: z.string().optional(),
      // Mark this post as a newsletter issue: it then appears in the
      // /newsletter/ archive and gets a build-time email body at
      // /newsletter/email/<translationKey>.<lang>.json. Requires a
      // translationKey, since a campaign is keyed on the translation pair —
      // enforced by the refine() below.
      newsletter: z.boolean().default(false),
      // Subject line override for the email. Falls back to `title`.
      newsletterSubject: z
        .string()
        .max(120, "newsletterSubject must be ≤ 120 characters")
        .optional(),
      // When to email this issue. PRESENCE OF THIS FIELD IS WHAT SENDS IT:
      // the build writes every entry that has one into
      // /newsletter/email/schedule.json, and the Worker tick reconciles that
      // manifest into `campaigns` rows (see reconcileSchedule() in
      // src/lib/newsletter/tick.ts). Absent, the issue publishes to the site
      // and no email is ever sent — which is the default for every post.
      //
      // Write a full timestamp with the Taipei offset, e.g.
      //   newsletterSendAt: 2026-12-10T11:00:00+08:00
      // YAML parses that to an instant, so there is no UTC arithmetic to do
      // by hand and no ambiguity about which zone it meant.
      //
      // Both language files must carry the SAME value — a campaign sends the
      // translation pair — which the "validate-translations" integration
      // enforces at build time.
      newsletterSendAt: z.coerce.date().optional(),
    })
    .refine((d) => !d.newsletter || !!d.translationKey, {
      message:
        "newsletter: true requires a translationKey (a campaign sends the " +
        "zh-TW and en versions together)",
      path: ["translationKey"],
    })
    // A send time on a post that is not an issue would be silently ignored:
    // the email body is only built for entries with `newsletter: true`, so
    // there would be nothing to send. Fail loudly instead.
    .refine((d) => !d.newsletterSendAt || d.newsletter, {
      message:
        "newsletterSendAt requires newsletter: true (only an issue has an " +
        "email body to send)",
      path: ["newsletterSendAt"],
    })
    // updatedAt defaults to publishedAt when omitted.
    .transform((data) => ({
      ...data,
      updatedAt: data.updatedAt ?? data.publishedAt,
    })),
});

/**
 * Newsletter issues that are NOT blog posts — link roundups, short notes,
 * anything written for the list rather than for the archive's main timeline.
 * One Markdown file per language, flat (no category folder):
 *   src/content/issues/<slug>.<lang>.md
 *
 * Deliberately close to `posts` but not the same collection:
 *   - no `category` and no `themes` (issues are not part of the knowledge
 *     map), and
 *   - `translationKey` is REQUIRED, not optional, because an issue only exists
 *     to be sent and a campaign sends the translation pair.
 *
 * Rendered at /newsletter/<slug>/ and /en/newsletter/<slug>/, listed in the
 * archive alongside posts marked `newsletter: true`.
 */
const issues = defineCollection({
  loader: glob({
    pattern: "**/*.md",
    base: "./src/content/issues",
    // Same reason as `posts`: keep the ".<lang>" suffix intact on the id so
    // slug/lang recovery in src/utils/i18n.ts works.
    generateId: ({ entry }) => entry.replace(/\.md$/, ""),
  }),
  schema: z
    .object({
      title: z.string(),
      description: z.string().max(200, "description must be ≤ 200 characters"),
      tldr: z.string().max(400, "tldr must be ≤ 400 characters").optional(),
      tags: z
        .array(z.string().regex(KEBAB, "tags must be lowercase kebab-case"))
        .min(1, "at least 1 tag is required")
        .max(8, "at most 8 tags are allowed"),
      publishedAt: z.coerce.date(),
      updatedAt: z.coerce.date().optional(),
      draft: z.boolean().default(true),
      lang: z.enum(["zh-TW", "en"]),
      // Required here, unlike on `posts`.
      translationKey: z.string(),
      newsletterSubject: z
        .string()
        .max(120, "newsletterSubject must be ≤ 120 characters")
        .optional(),
      // Same meaning as on `posts`: its presence is what schedules the send.
      // An issue always has an email body (the whole collection is opt-in by
      // existing), so there is no `newsletter` flag to check here.
      newsletterSendAt: z.coerce.date().optional(),
      // Email only: no page at /newsletter/<slug>/, no archive entry, no
      // sitemap or feed entry, and no "read online" link in the email. For a
      // one-off notice to the list that does not belong on the public site.
      emailOnly: z.boolean().default(false),
      // Send only to subscribers in these warm-up tiers (1 to 4). Absent means
      // every tier. Both languages must carry the same list.
      newsletterTiers: z
        .array(z.number().int().min(1).max(4))
        .min(1, "newsletterTiers needs at least one tier, or remove it")
        .optional(),
    })
    .transform((data) => ({
      ...data,
      updatedAt: data.updatedAt ?? data.publishedAt,
    })),
});

/**
 * Email copies: wording that goes in the newsletter email INSTEAD of the blog
 * post's, so an email can differ from the article without touching it.
 *   src/content/emails/<translationKey>.<lang>.md
 *
 * Every field is optional and a blank one falls back to the post, so a copy
 * can change just the subject, or just the body. `source` says which
 * collection the key belongs to. These files are never rendered as pages; they
 * are read only when the email bodies are built (see applyEmailCopy() in
 * src/utils/newsletter.ts). Edited from /admin/newsletter/email-copy.
 *
 * The body is an intro, in Markdown: under the headline, then a light grey
 * divider, then the TL;DR and the post. The post is always included in full.
 */
const emails = defineCollection({
  loader: glob({
    // `_`-prefixed files (the template) are documentation, not copies.
    pattern: ["**/*.md", "!**/_*.md"],
    base: "./src/content/emails",
    generateId: ({ entry }) => entry.replace(/\.md$/, ""),
  }),
  schema: z.object({
    translationKey: z.string(),
    lang: z.enum(["zh-TW", "en"]),
    source: z.enum(["posts", "issues"]).default("posts"),
    subject: z.string().max(120, "subject must be ≤ 120 characters").optional(),
    title: z.string().max(200).optional(),
    description: z.string().max(200, "description must be ≤ 200 characters").optional(),
    tldr: z.string().max(400, "tldr must be ≤ 400 characters").optional(),
  }),
});

export const collections = { posts, issues, emails };
