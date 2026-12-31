import { getNewsletterEntries, type NewsletterEntry } from "../../../utils/newsletter";
import {
  buildIssueBodyHtml,
  buildIssueBodyText,
} from "../../../lib/newsletter/issue-body";
import {
  personalize,
  renderCheckupReportEmail,
  renderConfirmationEmail,
} from "../../../lib/newsletter/templates";
import { renderMapEmail, renderReminderEmail } from "../../../lib/map-email/templates";
import type { Lang } from "../../../utils/i18n";

/**
 * The dev-only email preview's catalogue.
 *
 * Everything here renders through the same functions the sender uses — the
 * build-time body builder in lib/newsletter/issue-body.ts and the templates
 * in lib/newsletter/templates.ts — so what the browser shows is what SES
 * would be handed, minus the recipient's real token. A preview with its own
 * copy of the markup would be worse than none: it would look right while the
 * real email was wrong.
 *
 * Underscore-prefixed, so Astro does not treat it as a route.
 */

/** Stands in for a real unsubscribe token, so the footer links render. */
const DEMO_TOKEN = "demo-token-not-a-real-subscriber";

export interface PreviewItem {
  /** URL segment: /dev/email/<id>/ */
  id: string;
  label: string;
  lang: Lang;
  /** Where the content came from, shown as a badge in the index. */
  source: "confirmation" | "sample" | "posts" | "issues";
  /** Subject line as it would appear in the inbox. */
  subject: string;
}

/**
 * A fixture issue, so the preview is useful before any real issue exists.
 *
 * It deliberately exercises the pieces that are easy to get wrong and hard to
 * notice: a TL;DR card, two h2s (which get numbered markers), an h3, a
 * blockquote, a list, inline bold and a link. If those four look right here,
 * an issue will look right in the inbox.
 */
function sampleEntry(lang: Lang): NewsletterEntry {
  const zh = lang === "zh-TW";
  const html = zh
    ? `<p>上週有位參與者在工作坊結束後問我：「我知道要給回饋，但每次講完都覺得對方防衛心更重了。」</p>
<h2>回饋不是資訊傳遞</h2>
<p>我們常把回饋想成一次資訊傳遞：我看到什麼、我說出來、對方收到。但實際上，回饋是一次<strong>關係事件</strong>。</p>
<blockquote><p>人在感到被評價的時候，學習的頻寬會急遽縮小。</p></blockquote>
<h2>三個可以立刻換掉的句型</h2>
<ul>
<li>「你太被動了」→「我注意到這兩次會議你沒有發言，想了解你的想法。」</li>
<li>「這份報告不行」→「這份報告的結論我看不出依據，可以帶我走一遍嗎？」</li>
</ul>
<h3>為什麼句型有用</h3>
<p>它把「評價」換成「觀察 + 好奇」。延伸閱讀可以看<a href="https://studiounfolding.cc/posts/">文章列表</a>。</p>`
    : `<p>A participant asked me after a workshop: "I know I'm supposed to give feedback, but every time I do, people get more defensive."</p>
<h2>Feedback is not information transfer</h2>
<p>We treat feedback as a transfer: I notice something, I say it, you receive it. In practice it is a <strong>relational event</strong>.</p>
<blockquote><p>When people feel evaluated, their bandwidth for learning narrows sharply.</p></blockquote>
<h2>Three sentences worth replacing</h2>
<ul>
<li>"You're too passive" → "I noticed you didn't speak in the last two meetings. What's your read?"</li>
<li>"This report doesn't work" → "I can't see what the conclusion rests on. Can you walk me through it?"</li>
</ul>
<h3>Why the phrasing matters</h3>
<p>It swaps evaluation for observation plus curiosity. More in the <a href="https://studiounfolding.cc/en/posts/">archive</a>.</p>`;

  const published = new Date("2026-12-09T01:00:00Z");

  return {
    collection: "posts",
    translationKey: "sample-issue",
    slug: "sample-issue",
    lang,
    title: zh
      ? "回饋不是資訊傳遞，是一次關係事件"
      : "Feedback is not information transfer",
    description: zh
      ? "為什麼好意的回饋常常讓人防衛，以及三個可以立刻換掉的句型。"
      : "Why well-meant feedback makes people defensive, and three sentences to replace.",
    tldr: zh
      ? "回饋的第一秒，對方處理的是「你怎麼看我」，不是你說的內容。"
      : "In the first second, people process how you see them — not what you said.",
    tags: ["feedback", "facilitation"],
    category: "L&D",
    publishedAt: published,
    updatedAt: published,
    subject: zh
      ? "回饋不是資訊傳遞，是一次關係事件"
      : "Feedback is not information transfer",
    href: zh ? "/posts/sample-issue/" : "/en/posts/sample-issue/",
    html,
  };
}

function mapEmails(lang: Lang) {
  const zh = lang === "zh-TW";
  const about = {
    lang,
    token: DEMO_TOKEN,
    topic: zh ? "建立運動習慣" : "exercising regularly",
    step: zh ? "週三下班後，換上球鞋走到公園" : "Put on my trainers after work on Wednesday and walk to the park",
  };
  return {
    map: renderMapEmail({ ...about, reminder: true, confirmToken: DEMO_TOKEN }),
    reminder: renderReminderEmail(about),
  };
}

/** Every real issue, keyed as `<translationKey>.<lang>` — the sender's key. */
async function realEntries(): Promise<Map<string, NewsletterEntry>> {
  const map = new Map<string, NewsletterEntry>();
  for (const lang of ["zh-TW", "en"] as Lang[]) {
    for (const entry of await getNewsletterEntries(lang)) {
      map.set(`${entry.translationKey}.${lang}`, entry);
    }
  }
  return map;
}

/** The catalogue, in the order the index lists it. */
export async function listPreviews(): Promise<PreviewItem[]> {
  const items: PreviewItem[] = [];

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    items.push({
      id: `confirm.${lang}`,
      label: lang === "zh-TW" ? "確認訂閱信" : "Confirmation email",
      lang,
      source: "confirmation",
      subject: renderConfirmationEmail(lang, DEMO_TOKEN).subject,
    });
  }

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    items.push({
      id: `checkup-report.${lang}`,
      label: lang === "zh-TW" ? "檢測報告信" : "Checkup report email",
      lang,
      source: "confirmation",
      subject: renderCheckupReportEmail(lang, DEMO_TOKEN).subject,
    });
  }

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    const { map, reminder } = mapEmails(lang);
    items.push(
      { id: `map.${lang}`, label: "Journey map", lang, source: "confirmation", subject: map.subject },
      { id: `map-reminder.${lang}`, label: "Journey map reminder", lang, source: "confirmation", subject: reminder.subject },
    );
  }

  for (const lang of ["zh-TW", "en"] as Lang[]) {
    const entry = sampleEntry(lang);
    items.push({
      id: `sample.${lang}`,
      label: entry.title,
      lang,
      source: "sample",
      subject: entry.subject,
    });
  }

  for (const [id, entry] of await realEntries()) {
    items.push({
      id,
      label: entry.title,
      lang: entry.lang,
      source: entry.collection,
      subject: entry.subject,
    });
  }

  return items;
}

export interface RenderedPreview {
  subject: string;
  html: string;
  text: string;
}

/** Render one preview by id, or null if the id is unknown. */
export async function renderPreview(
  id: string,
): Promise<RenderedPreview | null> {
  const [kind, ...rest] = id.split(".");
  const lang = rest.join(".") as Lang;
  const isLang = lang === "zh-TW" || lang === "en";

  if (kind === "confirm" && isLang) {
    return renderConfirmationEmail(lang, DEMO_TOKEN);
  }

  if (kind === "checkup-report" && isLang) {
    return renderCheckupReportEmail(lang, DEMO_TOKEN);
  }

  if (kind === "map" && isLang) return mapEmails(lang).map;
  if (kind === "map-reminder" && isLang) return mapEmails(lang).reminder;

  if (kind === "sample" && isLang) {
    return renderIssue(sampleEntry(lang));
  }

  const entry = (await realEntries()).get(id);
  return entry ? renderIssue(entry) : null;
}

/** Build an issue body and substitute the footer, as the sender does. */
function renderIssue(entry: NewsletterEntry): RenderedPreview {
  const personalized = personalize(
    { html: buildIssueBodyHtml(entry), text: buildIssueBodyText(entry) },
    entry.lang,
    DEMO_TOKEN,
  );
  return { subject: entry.subject, ...personalized };
}
