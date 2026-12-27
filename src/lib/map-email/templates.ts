import type { Lang } from "../../utils/i18n";
import { FONTS, LIGHT, RADIUS, SPACE } from "../newsletter/brand-email";
import { ORIGIN, confirmUrl } from "../newsletter/strings";
import { button, escapeHtml, shell, type RenderedEmail } from "../newsletter/templates";
import { ANSWERS } from "./queries";
import { ANSWER_TEXT, mapStrings } from "./strings";

/** The picture's name inside the email. */
export const IMAGE_ID = "journey-map";

/** Where the email's links go: cancel, refuse further mail, or answer. */
export function mapEmailUrl(token: string, answer?: string): string {
  return `${ORIGIN}/map-email/?token=${token}${answer ? `&a=${answer}` : ""}`;
}

/**
 * Mail apps turn "example.com" into a link by themselves. People write the topic
 * and the step, and could send them to someone else's address, so a dot inside
 * something like a web address becomes a look-alike that is never linked.
 */
export function unlinked(text: string): string {
  return text.replace(/:\/\//g, " ").replace(/(?<=[\p{L}\p{N}-])\.(?=[\p{L}\p{N}])/gu, "\u2024");
}

const line = (html: string, size = "17px") =>
  `<p class="uwp-text" style="margin:0 0 ${SPACE[4]};font-size:${size};line-height:1.75;color:${LIGHT.text};">${html}</p>`;

const heading = (text: string) =>
  `<h1 class="uwp-text" style="margin:0 0 ${SPACE[4]};font-family:${FONTS.display};font-size:26px;line-height:1.3;font-weight:600;color:${LIGHT.text};">${escapeHtml(text)}</h1>`;

const link = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" style="color:${LIGHT.link};text-decoration:underline;">${escapeHtml(label)}</a>`;

const labelled = (label: string, text: string) =>
  `<div class="uwp-sunken" style="margin:0 0 ${SPACE[4]};padding:${SPACE[4]} ${SPACE[5]};background:${LIGHT.sunken};border-radius:${RADIUS.md};">
<p class="uwp-muted" style="margin:0;font-size:14px;line-height:1.6;color:${LIGHT.muted};">${escapeHtml(label)}</p>
<p class="uwp-text" style="margin:0;font-size:17px;line-height:1.6;font-weight:700;color:${LIGHT.text};">${escapeHtml(text)}</p>
</div>`;

function footer(lang: Lang, token: string) {
  const t = mapStrings(lang);
  const privacy = `${ORIGIN}${lang === "en" ? "/en" : ""}/privacy/#journey-map`;
  const small = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="color:${LIGHT.subtle};text-decoration:underline;">${escapeHtml(label)}</a>`;
  return {
    html: `<p style="margin:0 0 ${SPACE[1]};">Peggy · Studio Unfolding · ${small(`${ORIGIN}/`, "studiounfolding.cc")}</p>
<p style="margin:0;">${escapeHtml(t.why)} ${small(mapEmailUrl(token), t.stop)} · ${small(privacy, t.privacy)}</p>`,
    text: `Peggy · Studio Unfolding · ${ORIGIN}/\n${t.why}\n${t.stop} ${mapEmailUrl(token)}\n${t.privacy}: ${privacy}`,
  };
}

interface About {
  lang: Lang;
  token: string;
  topic: string;
  step: string;
}

/** The map someone asked for. The picture is attached as IMAGE_ID. */
export function renderMapEmail(
  options: About & { reminder: boolean; confirmToken?: string },
): RenderedEmail {
  const { lang, token, reminder, confirmToken } = options;
  const topic = unlinked(options.topic);
  const step = unlinked(options.step);
  const t = mapStrings(lang);
  const foot = footer(lang, token);

  const bodyHtml = [
    heading(t.mapHeading),
    line(escapeHtml(t.mapIntro)),
    `<img src="cid:${IMAGE_ID}" width="534" alt="${escapeHtml(t.imageAlt)}" style="display:block;width:100%;height:auto;margin:0 0 ${SPACE[5]};border:1px solid ${LIGHT.borderSubtle};border-radius:${RADIUS.md};">`,
    topic && labelled(t.topicLabel, topic),
    step && labelled(t.stepLabel, step),
    reminder &&
      line(`${escapeHtml(t.reminderNote)} ${link(mapEmailUrl(token), t.reminderCancel)}`, "15px"),
    confirmToken &&
      line(
        `${escapeHtml(t.newsletterNote)}<br>${link(confirmUrl(confirmToken), t.newsletterConfirm)}`,
        "15px",
      ),
    line(escapeHtml(t.reply), "15px"),
  ]
    .filter(Boolean)
    .join("\n");

  const text = [
    t.mapHeading,
    t.mapIntro,
    topic && `${t.topicLabel}: ${topic}`,
    step && `${t.stepLabel}: ${step}`,
    reminder && `${t.reminderNote}\n${t.reminderCancel}: ${mapEmailUrl(token)}`,
    confirmToken && `${t.newsletterNote}\n${confirmUrl(confirmToken)}`,
    t.reply,
    foot.text,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    subject: t.mapSubject,
    html: shell({ lang, preheader: t.mapIntro, bodyHtml, footerHtml: foot.html, showMasthead: false }),
    text,
  };
}

/** The one reminder, 5 days later, with one question. */
export function renderReminderEmail(options: About): RenderedEmail {
  const { lang, token } = options;
  const topic = unlinked(options.topic);
  const step = unlinked(options.step);
  const t = mapStrings(lang);
  const foot = footer(lang, token);
  const answers = ANSWERS.map((answer) => ({
    label: ANSWER_TEXT[lang][answer].label,
    url: mapEmailUrl(token, answer),
  }));

  const bodyHtml = [
    heading(t.reminderHeading),
    line(escapeHtml(t.reminderIntro)),
    labelled(topic || t.stepLabel, step),
    line(escapeHtml(t.reminderAsk)),
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${answers
      .map(({ url, label }) => `<td style="padding-right:${SPACE[3]};">${button(url, label, true)}</td>`)
      .join("")}</tr></table>`,
    line(escapeHtml(t.reply), "15px"),
    line(escapeHtml(t.reminderLast), "15px"),
  ].join("\n");

  const text = [
    t.reminderHeading,
    `${t.reminderIntro}\n${step}`,
    `${t.reminderAsk}\n${answers.map(({ url, label }) => `${label}: ${url}`).join("\n")}`,
    t.reply,
    t.reminderLast,
    foot.text,
  ].join("\n\n");

  return {
    subject: t.reminderSubject,
    html: shell({ lang, preheader: t.reminderIntro + step, bodyHtml, footerHtml: foot.html, showMasthead: false }),
    text,
  };
}
