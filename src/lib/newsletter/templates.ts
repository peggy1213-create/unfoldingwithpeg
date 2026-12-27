import type { Lang } from "../../utils/i18n";
import { checkupOfferHtml, checkupOfferText } from "../checkup-offer";
import {
  CONTENT_WIDTH,
  DARK,
  FONTS,
  LIGHT,
  PALETTE,
  RADIUS,
  SPACE,
  emailAccent,
} from "./brand-email";
import {
  ORIGIN,
  SENDER,
  checkupReportUrl,
  confirmUrl,
  preferencesUrl,
  strings,
  unsubscribePageUrl,
} from "./strings";

/**
 * Email HTML, styled to match the site.
 *
 * Colours, type and spacing come from src/lib/newsletter/brand-email.ts, which
 * mirrors the `--uwp-*` tokens in global.css. The layout follows the site's
 * own structure: the warm off-white page background (--uwp-color-bg) with the
 * content on a white card (--uwp-color-surface), a masthead, and the
 * category's accent colour running through the hairline, the numbered section
 * headings and the blockquote rule.
 *
 * Three constraints shape how that is expressed, all of them email's:
 *
 *   1. No CSS custom properties — Outlook drops `var()` and leaves the element
 *      unstyled, so every value is literal.
 *   2. No web fonts — Gmail strips `@font-face`. The stacks name the site's
 *      faces anyway so they resolve where installed, but the CJK fallbacks are
 *      what most readers will actually see.
 *   3. Tables for anything that must hold its shape in Outlook, which ignores
 *      most of modern CSS layout.
 *
 * The brand mark is set as TEXT, not an image: most clients block remote
 * images by default, and a masthead that renders as a grey box for half the
 * list is worse than no image at all.
 *
 * Issue bodies are not rendered here — they are generated at build time into
 * /newsletter/email/<key>.<lang>.json, because the Workers free plan allows
 * 10 ms of CPU per invocation. This module holds the shell and the
 * transactional emails.
 */

/** Minimal HTML escaping for interpolated values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface ShellOptions {
  lang: Lang;
  /** Shown in the preview pane; keep under ~100 characters. */
  preheader: string;
  bodyHtml: string;
  footerHtml: string;
  /** Category accent. Defaults to the issues accent. */
  accent?: string;
  /** Small label above the title in the masthead, e.g. a category name. */
  eyebrow?: string;
  /** Set false to leave out the name and accent rule at the top. */
  showMasthead?: boolean;
}

/**
 * Dark-mode overrides.
 *
 * Apple Mail, Outlook for Mac and a few others honour `prefers-color-scheme`;
 * Gmail does not and will show the light version, which is fine. Every rule
 * needs `!important` because it has to beat the inline styles that the rest of
 * this file depends on. Deliberately limited to surfaces and text: recolouring
 * every element is where dark-mode email usually goes wrong.
 */
function darkModeStyles(): string {
  return `
@media (prefers-color-scheme: dark) {
  .uwp-page { background: ${DARK.bg} !important; }
  .uwp-card { background: ${DARK.surface} !important; border-color: ${DARK.borderSubtle} !important; }
  .uwp-text, .uwp-card p, .uwp-card li, .uwp-card h1, .uwp-card h2, .uwp-card h3, .uwp-card h4,
  .uwp-card strong, .uwp-card b, .uwp-card em, .uwp-card i { color: ${DARK.text} !important; }
  .uwp-card td, .uwp-card th { color: ${DARK.text} !important; border-color: ${DARK.borderSubtle} !important; }
  .uwp-card th { background: ${DARK.sunken} !important; }
  .uwp-muted, .uwp-card .uwp-muted, .uwp-card blockquote { color: ${DARK.muted} !important; }
  .uwp-subtle, .uwp-card .uwp-subtle { color: ${DARK.subtle} !important; }
  .uwp-card a { color: ${DARK.link} !important; }
  .uwp-sunken { background: ${DARK.sunken} !important; }
  .uwp-rule { border-color: ${DARK.borderSubtle} !important; }
  .uwp-btn { background: ${DARK.buttonBg} !important; }
  .uwp-btn a { color: ${DARK.buttonText} !important; }
  .uwp-brand-accent { color: ${PALETTE.rose200} !important; }
}`;
}

/**
 * The masthead: the publication's name, set in the display face.
 *
 * Text rather than the SVG wordmark in public/assets/brand/, because remote
 * images are blocked by default in Gmail, Outlook and Apple Mail's privacy
 * mode. The accent rule beneath it is the one piece of colour that always
 * renders, so it does the work the logo would.
 *
 * Font stack matches the wordmark SVG's own (Noto Sans / Segoe UI / Helvetica
 * / Arial) rather than FONTS.display: the masthead is always set in Latin
 * text, so it doesn't need the CJK fallbacks the rest of the email carries,
 * and matching the SVG's stack exactly keeps the rendered glyphs the same
 * shape as the logo wherever Noto Sans itself isn't installed.
 *
 * The wordmark SVG and the site header run the name together as
 * "Unfoldingwithpeg", which works as a logo lockup sitting next to the mark
 * icon, but alone as plain text in an inbox it reads as a typo rather than a
 * brand name. So the masthead keeps the space ("Unfolding with") while still
 * taking the colour split from the wordmark.
 */
const MASTHEAD_FONT = `'Noto Sans', 'Segoe UI', Helvetica, Arial, sans-serif`;

function masthead(accent: string, eyebrow?: string): string {
  return `<tr>
<td style="padding:${SPACE[6]} ${SPACE[8]} 0;">
<p class="uwp-text" style="margin:0;font-family:${MASTHEAD_FONT};font-size:15px;font-weight:600;letter-spacing:-0.01em;color:${LIGHT.text};">Unfolding with <span class="uwp-brand-accent" style="color:${PALETTE.rose700};">peg</span></p>
<div style="height:3px;width:44px;margin-top:${SPACE[3]};background:${accent};border-radius:${RADIUS.pill};"></div>
${
  eyebrow
    ? `<p class="uwp-subtle" style="margin:${SPACE[5]} 0 0;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${LIGHT.subtle};">${escapeHtml(eyebrow)}</p>`
    : ""
}
</td>
</tr>`;
}

export function shell({
  lang,
  preheader,
  bodyHtml,
  footerHtml,
  accent = emailAccent(),
  eyebrow,
  showMasthead = true,
}: ShellOptions): string {
  const htmlLang = lang === "zh-TW" ? "zh-Hant-TW" : "en";
  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>unfolding with Peg</title>
<style>${darkModeStyles()}</style>
</head>
<body class="uwp-page" style="margin:0;padding:0;background:${LIGHT.bg};color:${LIGHT.text};font-family:${FONTS.sans};font-size:17px;line-height:1.75;-webkit-font-smoothing:antialiased;">
<!-- Preheader: shown in the inbox preview, hidden in the body. -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${LIGHT.bg};">
<tr>
<td align="center" style="padding:${SPACE[8]} ${SPACE[4]};">

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${CONTENT_WIDTH}" class="uwp-card" style="width:100%;max-width:${CONTENT_WIDTH}px;background:${LIGHT.surface};border:1px solid ${LIGHT.borderSubtle};border-radius:${RADIUS.lg};">
${showMasthead ? masthead(accent, eyebrow) : ""}
<tr>
<td style="padding:${showMasthead ? SPACE[6] : SPACE[8]} ${SPACE[8]} ${SPACE[8]};">
${bodyHtml}
</td>
</tr>
<tr>
<td class="uwp-rule" style="padding:0 ${SPACE[8]};border-top:1px solid ${LIGHT.borderSubtle};"></td>
</tr>
<tr>
<td class="uwp-subtle" style="padding:${SPACE[5]} ${SPACE[8]} ${SPACE[6]};font-size:13px;line-height:1.7;color:${LIGHT.subtle};">
${footerHtml}
</td>
</tr>
</table>

</td>
</tr>
</table>
</body>
</html>`;
}

/** A link styled as a button, in a table so Outlook honours the background. */
export function button(href: string, label: string, small = false): string {
  const padding = small ? `${SPACE[2]} ${SPACE[5]}` : `${SPACE[4]} ${SPACE[8]}`;
  const margin = small ? SPACE[6] : SPACE[8];
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${margin} 0;">
<tr><td class="uwp-btn" style="background:${LIGHT.buttonBg};border-radius:${RADIUS.md};">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:${padding};color:${LIGHT.buttonText};text-decoration:none;font-family:${FONTS.sans};font-weight:700;font-size:${small ? "15px" : "17px"};letter-spacing:0.01em;">${escapeHtml(label)}</a>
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

  const bodyHtml = `<h1 class="uwp-text" style="margin:0 0 ${SPACE[4]};font-family:${FONTS.display};font-size:26px;line-height:1.2;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};">${escapeHtml(t.confirmHeading)}</h1>
<p class="uwp-text" style="margin:0;font-size:17px;line-height:1.75;color:${LIGHT.text};">${escapeHtml(t.confirmBody)}</p>
${button(url, t.confirmCta)}
<p class="uwp-muted" style="margin:0;font-size:14px;line-height:1.7;color:${LIGHT.muted};">${escapeHtml(t.confirmIgnore)}</p>`;

  const footerHtml = `<p style="margin:0 0 ${SPACE[1]};">unfolding with Peg · <a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a></p>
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
 * "Here's your report" email for the Learning Transfer Check.
 *
 * Carries no unsubscribe link: this is a one-off reply to someone who asked
 * for their report, whether or not they also ticked the newsletter box. The
 * link it carries is a bearer token (see checkup_reports.token) —
 * holding it is what proves the report is yours, same trust model as the
 * confirmation link.
 */
export function renderCheckupReportEmail(
  lang: Lang,
  reportToken: string,
): RenderedEmail {
  const t = strings(lang);
  const url = checkupReportUrl(reportToken);

  const bodyHtml = `<h1 class="uwp-text" style="margin:0 0 ${SPACE[4]};font-family:${FONTS.display};font-size:26px;line-height:1.2;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};">${escapeHtml(t.checkupReportHeading)}</h1>
<p class="uwp-text" style="margin:0;font-size:17px;line-height:1.75;color:${LIGHT.text};">${escapeHtml(t.checkupReportBody)}</p>
${button(url, t.checkupReportCta, true)}
<p class="uwp-text" style="margin:0;font-size:17px;line-height:1.75;color:${LIGHT.text};">${checkupOfferHtml(lang, `style="color:${LIGHT.link};text-decoration:underline;"`)}</p>`;

  // The logo always loads from the live site: the dev site is behind a password,
  // so a mail client could not fetch it from there. It sits on white because
  // its dark lettering would disappear on a dark-mode card.
  const footerHtml = `<p class="uwp-text" style="margin:0 0 ${SPACE[2]};font-size:15px;color:${LIGHT.text};">Peggy</p>
<p style="margin:0;"><a href="${ORIGIN}/" style="display:inline-block;vertical-align:top;padding:${SPACE[1]} 0;background:#ffffff;border-radius:${RADIUS.md};text-decoration:none;"><img src="https://studiounfolding.cc/assets/brand/logo-email.png" width="130" height="24" alt="Studio Unfolding" style="display:block;border:0;font-size:14px;color:${LIGHT.subtle};"></a></p>
<p style="margin:0;"><a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a></p>`;

  const text = [
    t.checkupReportHeading,
    "",
    t.checkupReportBody,
    "",
    url,
    "",
    checkupOfferText(lang),
    "",
    "—",
    "Peggy",
    `Studio Unfolding · ${ORIGIN}/`,
  ].join("\n");

  return {
    subject: t.checkupReportSubject,
    html: shell({
      lang,
      preheader: t.checkupReportBody,
      bodyHtml,
      footerHtml,
      showMasthead: false,
    }),
    text,
  };
}

/** The 6-digit code that signs a subscriber in to members-only resources. */
export function renderSignInCodeEmail(lang: Lang, code: string): RenderedEmail {
  const t =
    lang === "en"
      ? {
          subject: `${code} is your sign-in code`,
          heading: "Your sign-in code",
          body: "Type this code on the page you were on. It works once and expires in 10 minutes. If you didn't ask for it, you can ignore this email.",
        }
      : {
          subject: `${code} 是你的登入驗證碼`,
          heading: "你的登入驗證碼",
          body: "回到剛剛的頁面輸入這組驗證碼。驗證碼只能使用一次，10 分鐘後失效。如果不是你本人操作，忽略這封信即可。",
        };

  const bodyHtml = `<h1 class="uwp-text" style="margin:0 0 ${SPACE[4]};font-family:${FONTS.display};font-size:26px;line-height:1.2;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};">${escapeHtml(t.heading)}</h1>
<p class="uwp-text" style="margin:0 0 ${SPACE[4]};font-size:32px;letter-spacing:0.3em;font-weight:600;color:${LIGHT.text};">${escapeHtml(code)}</p>
<p class="uwp-text" style="margin:0;font-size:17px;line-height:1.75;color:${LIGHT.text};">${escapeHtml(t.body)}</p>`;

  const footerHtml = `<p style="margin:0 0 ${SPACE[1]};">unfolding with Peg · <a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a></p>
<p style="margin:0;">${escapeHtml(SENDER.from)}</p>`;

  return {
    subject: t.subject,
    html: shell({ lang, preheader: t.body, bodyHtml, footerHtml }),
    text: [t.heading, "", code, "", t.body, "", `unfolding with Peg · ${ORIGIN}/`].join("\n"),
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

  const html = `<p style="margin:0 0 ${SPACE[2]};">${escapeHtml(t.emailFooterFrom)}</p>
<p style="margin:0;">
<a href="${escapeHtml(unsubUrl)}" style="color:${LIGHT.subtle};text-decoration:underline;">${escapeHtml(t.emailUnsubscribe)}</a>
&nbsp;·&nbsp;
<a href="${escapeHtml(prefsUrl)}" style="color:${LIGHT.subtle};text-decoration:underline;">${escapeHtml(t.emailPreferences)}</a>
&nbsp;·&nbsp;
<a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a>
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

export { shell as emailShell, button as emailButton };
