import type { Lang } from "../../utils/i18n";
import {
  ORIGIN,
  SENDER,
  confirmUrl,
  preferencesUrl,
  strings,
  unsubscribePageUrl,
} from "./strings";

/**
 * Email HTML, kept deliberately plain.
 *
 * Single column, system fonts, no images, no web fonts, tables only where a
 * button needs one. This is a deliverability decision rather than an
 * aesthetic one: a heavily designed HTML email from a young domain is far more
 * likely to be filed as bulk than a plain one that looks like a person wrote
 * it. It also renders acceptably in every client without media queries.
 *
 * Issue bodies are NOT rendered here — they are generated at build time into
 * /newsletter/email/<key>.<lang>.json, because the Workers free plan allows
 * 10 ms of CPU per invocation and rendering Markdown per recipient would never
 * fit. This module holds only the transactional emails (confirmation), which
 * are short, fixed, and sent one at a time.
 */

/** Minimal HTML escaping for interpolated values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const BRAND = {
  ink: "#1a1a1a",
  muted: "#6b6b6b",
  rule: "#e5e5e5",
  link: "#1f5f8b",
} as const;

interface ShellOptions {
  lang: Lang;
  /** Shown in the preview pane; keep under ~100 characters. */
  preheader: string;
  bodyHtml: string;
  footerHtml: string;
}

function shell({ lang, preheader, bodyHtml, footerHtml }: ShellOptions): string {
  const htmlLang = lang === "zh-TW" ? "zh-Hant-TW" : "en";
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>unfolding with Peg</title>
</head>
<body style="margin:0;padding:0;background:#ffffff;color:${BRAND.ink};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;font-size:16px;line-height:1.7;">
<!-- Preheader: shown in the inbox preview, hidden in the body. -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<div style="max-width:600px;margin:0 auto;padding:32px 20px;">
${bodyHtml}
<hr style="border:0;border-top:1px solid ${BRAND.rule};margin:32px 0 16px;">
<div style="font-size:13px;line-height:1.6;color:${BRAND.muted};">
${footerHtml}
</div>
</div>
</body>
</html>`;
}

/** A centred link styled as a button, in a table so Outlook honours it. */
function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
<tr><td style="background:${BRAND.ink};border-radius:6px;">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * The double opt-in confirmation email.
 *
 * Carries no unsubscribe link, and must not: the recipient is not subscribed
 * yet, and the way to decline is to do nothing. The body says so explicitly,
 * which is also what stops it being reported as spam by someone whose address
 * was entered by a third party.
 */
export function renderConfirmationEmail(
  lang: Lang,
  confirmToken: string,
): RenderedEmail {
  const t = strings(lang);
  const url = confirmUrl(confirmToken);

  const bodyHtml = `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.4;">${escapeHtml(t.confirmHeading)}</h1>
<p style="margin:0 0 8px;">${escapeHtml(t.confirmBody)}</p>
${button(url, t.confirmCta)}
<p style="margin:0;font-size:14px;color:${BRAND.muted};">${escapeHtml(t.confirmIgnore)}</p>`;

  const footerHtml = `<p style="margin:0 0 6px;">unfolding with Peg · <a href="${ORIGIN}/" style="color:${BRAND.link};">studiounfolding.cc</a></p>
<p style="margin:0;">${escapeHtml(SENDER.from)}</p>`;

  const text = [
    t.confirmHeading,
    "",
    t.confirmBody,
    "",
    url,
    "",
    t.confirmIgnore,
    "",
    "—",
    `unfolding with Peg · ${ORIGIN}/`,
  ].join("\n");

  return {
    subject: t.confirmSubject,
    html: shell({ lang, preheader: t.confirmBody, bodyHtml, footerHtml }),
    text,
  };
}

/**
 * The footer appended to every issue, per language and per subscriber.
 *
 * Built here and substituted into the build-time body at send time, because it
 * is the only part of an issue email that varies per recipient — it carries
 * their permanent unsubscribe token. See UNSUBSCRIBE_PLACEHOLDER below.
 */
export function renderIssueFooter(lang: Lang, unsubscribeToken: string) {
  const t = strings(lang);
  const unsubUrl = unsubscribePageUrl(unsubscribeToken);
  const prefsUrl = preferencesUrl(unsubscribeToken);

  const html = `<p style="margin:0 0 8px;">${escapeHtml(t.emailFooterFrom)}</p>
<p style="margin:0;">
<a href="${escapeHtml(unsubUrl)}" style="color:${BRAND.muted};">${escapeHtml(t.emailUnsubscribe)}</a>
&nbsp;·&nbsp;
<a href="${escapeHtml(prefsUrl)}" style="color:${BRAND.muted};">${escapeHtml(t.emailPreferences)}</a>
&nbsp;·&nbsp;
<a href="${ORIGIN}/" style="color:${BRAND.muted};">studiounfolding.cc</a>
</p>`;

  const text = [
    t.emailFooterFrom,
    `${t.emailUnsubscribe}: ${unsubUrl}`,
    `${t.emailPreferences}: ${prefsUrl}`,
  ].join("\n");

  return { html, text };
}

/**
 * Placeholders left in the build-time email bodies, replaced per recipient at
 * send time. A plain string replace is the entire per-email CPU cost, which is
 * what keeps a batch inside the free plan's 10 ms budget.
 */
export const PLACEHOLDERS = {
  footerHtml: "{{FOOTER_HTML}}",
  footerText: "{{FOOTER_TEXT}}",
} as const;

/** Substitute the per-subscriber footer into a prebuilt issue body. */
export function personalize(
  body: { html: string; text: string },
  lang: Lang,
  unsubscribeToken: string,
): { html: string; text: string } {
  const footer = renderIssueFooter(lang, unsubscribeToken);
  return {
    html: body.html.split(PLACEHOLDERS.footerHtml).join(footer.html),
    text: body.text.split(PLACEHOLDERS.footerText).join(footer.text),
  };
}

export { shell as emailShell, button as emailButton, BRAND as EMAIL_BRAND };
