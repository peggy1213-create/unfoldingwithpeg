/**
 * Minimal CSS inliner for email HTML.
 *
 * Email clients are inconsistent about `<style>` in `<head>` — Gmail's web and
 * mobile apps honour it, several others strip it — so the styles that matter
 * are written onto the elements themselves. This is deliberately a fixed,
 * small tag list applied with regular expressions rather than a real CSS
 * inliner (juice, premailer): those parse a full stylesheet and a full DOM,
 * which is a large dependency and a lot of work to style the handful of
 * elements Markdown can actually produce.
 *
 * Runs at BUILD time, in Node, not in the Worker — so its cost is irrelevant
 * to the 10 ms CPU budget the sender runs under.
 *
 * Any element not listed keeps the client's default, which for Markdown output
 * is acceptable: the shell sets the body font and colour, and those inherit.
 */

import { FONTS, LIGHT, PALETTE, RADIUS, SPACE } from "./brand-email";

/**
 * Per-tag style declarations, built from the site's tokens.
 *
 * These mirror `.post__body` in src/components/PostView.astro as closely as
 * email allows — the same link colour and underline, the same blockquote
 * treatment, the same generous line height — so an issue in the inbox reads
 * as the same publication as the page it links to.
 *
 * `accent` is the post's category colour, which the site uses on h2 markers
 * and the blockquote rule.
 */
function stylesFor(accent: string): Record<string, string> {
  return {
    // .post__body is 1.0625rem / --uwp-leading-relaxed.
    p: `margin:0 0 ${SPACE[5]};font-size:17px;line-height:1.75;color:${LIGHT.text};`,
    // .post__body a — underlined, offset, in --uwp-color-primary-emphasis.
    a: `color:${LIGHT.link};text-decoration:underline;text-underline-offset:0.2em;`,
    h1: `margin:${SPACE[10]} 0 ${SPACE[4]};font-family:${FONTS.display};font-size:28px;line-height:1.15;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};`,
    // h2 is handled separately — see numberHeadings().
    h3: `margin:${SPACE[10]} 0 ${SPACE[3]};font-family:${FONTS.display};font-size:20px;line-height:1.3;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};`,
    h4: `margin:${SPACE[8]} 0 ${SPACE[2]};font-family:${FONTS.display};font-size:17px;font-weight:600;color:${LIGHT.text};`,
    ul: `margin:0 0 ${SPACE[5]};padding-left:${SPACE[6]};`,
    ol: `margin:0 0 ${SPACE[5]};padding-left:${SPACE[6]};`,
    li: `margin:0 0 ${SPACE[2]};font-size:17px;line-height:1.75;color:${LIGHT.text};`,
    // .post__body blockquote — accent rule, larger, muted.
    blockquote: `margin:${SPACE[6]} 0;padding:${SPACE[1]} 0 ${SPACE[1]} ${SPACE[5]};border-left:3px solid ${accent};font-size:18px;line-height:1.7;color:${LIGHT.muted};`,
    pre: `margin:0 0 ${SPACE[5]};padding:${SPACE[4]};background:${LIGHT.sunken};border:1px solid ${LIGHT.borderSubtle};border-radius:${RADIUS.md};overflow-x:auto;font-family:${FONTS.mono};font-size:14px;line-height:1.6;`,
    code: `font-family:${FONTS.mono};background:${LIGHT.sunken};padding:2px 5px;border-radius:${RADIUS.sm};font-size:0.9em;`,
    hr: `border:0;border-top:1px solid ${LIGHT.borderSubtle};margin:${SPACE[10]} 0;`,
    // .post__body img — rounded, with a hairline, as on the site.
    img: `max-width:100%;height:auto;display:block;border:1px solid ${LIGHT.borderSubtle};border-radius:${RADIUS.md};`,
    table: `border-collapse:collapse;width:100%;margin:0 0 ${SPACE[5]};font-size:15px;`,
    th: `border:1px solid ${LIGHT.borderSubtle};padding:${SPACE[2]};text-align:left;background:${LIGHT.sunken};font-weight:700;`,
    td: `border:1px solid ${LIGHT.borderSubtle};padding:${SPACE[2]};`,
    strong: `font-weight:700;color:${LIGHT.text};`,
    em: "font-style:italic;",
  };
}

/**
 * The site's numbered section headings, reproduced for email.
 *
 * On a post page each `h2` sits under a hairline and carries a
 * zero-padded counter in the category's accent colour (see
 * `.post__body h2::before` in PostView.astro). `::before` does not exist in
 * email, so the number is emitted as a real element — which is also why this
 * runs as its own pass rather than through the tag table.
 */
function numberHeadings(html: string, accent: string): string {
  let n = 0;
  return html.replace(
    /<h2([^>]*)>([\s\S]*?)<\/h2>/gi,
    (_match, attrs: string, inner: string) => {
      n += 1;
      const counter = String(n).padStart(2, "0");
      return (
        `<h2${attrs} style="margin:${SPACE[16]} 0 ${SPACE[4]};padding-top:${SPACE[6]};` +
        `border-top:1px solid ${LIGHT.borderSubtle};font-family:${FONTS.display};` +
        `font-size:24px;line-height:1.3;letter-spacing:-0.02em;font-weight:600;color:${LIGHT.text};">` +
        `<span style="display:block;margin-bottom:${SPACE[2]};font-family:${FONTS.sans};` +
        `font-size:14px;font-weight:700;letter-spacing:0.04em;color:${accent};">${counter}</span>` +
        `${inner}</h2>`
      );
    },
  );
}

/**
 * `code` inside `pre` must not get the inline-code background and padding, so
 * the block case is normalised first and then skipped.
 */
function styleCodeBlocks(html: string, styles: Record<string, string>): string {
  return html.replace(
    /<pre([^>]*)>\s*<code([^>]*)>/gi,
    (_match, preAttrs: string, codeAttrs: string) =>
      `<pre${preAttrs} style="${styles.pre}"><code${codeAttrs} style="font-family:${FONTS.mono};background:transparent;padding:0;border-radius:0;">`,
  );
}

/**
 * Add `style="…"` to every occurrence of the listed tags.
 *
 * An element that already carries a `style` attribute is left alone: the
 * Markdown pipeline or the author put it there deliberately, and overwriting
 * it would be surprising.
 *
 * `accent` is the entry's category colour — see emailAccent() in
 * brand-email.ts.
 */
export function inlineEmailStyles(html: string, accent = PALETTE.rose400): string {
  const styles = stylesFor(accent);

  // h2 first: it is rewritten wholesale, and the generic pass must not then
  // find it again without a style attribute.
  let out = numberHeadings(html, accent);
  out = styleCodeBlocks(out, styles);

  for (const [tag, style] of Object.entries(styles)) {
    // `pre` and the `code` inside it are handled above; `h2` by numberHeadings.
    if (tag === "pre") continue;

    const pattern = new RegExp(`<${tag}(\\s[^>]*)?>`, "gi");
    out = out.replace(pattern, (match, attrs: string | undefined) => {
      const existing = attrs ?? "";
      if (/\sstyle\s*=/i.test(existing)) return match;
      // Self-closing forms (<hr/>, <img ... />) keep their slash.
      const selfClosing = existing.trimEnd().endsWith("/");
      const cleaned = selfClosing
        ? existing.trimEnd().slice(0, -1).trimEnd()
        : existing;
      return `<${tag}${cleaned} style="${style}"${selfClosing ? " /" : ""}>`;
    });
  }

  return out;
}

/**
 * A plain-text alternative derived from the rendered HTML.
 *
 * Every email needs a real text/plain part: a message with only an HTML body
 * scores worse with spam filters, and some clients show nothing useful
 * without it. This is not a general HTML-to-text converter — it handles what
 * Markdown produces, keeps link targets visible in parentheses (since a text
 * reader cannot click an anchor), and collapses the whitespace that block
 * elements leave behind.
 */
export function htmlToText(html: string): string {
  let text = html;

  // Links: "label (https://url)" — the URL matters in plain text.
  text = text.replace(
    /<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, label: string) => {
      const clean = label.replace(/<[^>]+>/g, "").trim();
      return clean && clean !== href ? `${clean} (${href})` : href;
    },
  );

  // Headings get an underline, so structure survives.
  text = text.replace(
    /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_m, _level: string, inner: string) => {
      const clean = inner.replace(/<[^>]+>/g, "").trim();
      return `\n\n${clean}\n${"-".repeat(Math.min(clean.length, 60))}\n`;
    },
  );

  text = text
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/li>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|blockquote|pre|table|tr)>/gi, "\n\n")
    .replace(/<hr\s*\/?>/gi, "\n\n---\n\n")
    .replace(/<[^>]+>/g, "");

  // Entities that Markdown output actually produces.
  text = text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    // Markdown renders a "loose" list as <li><p>…</p></li>, so the paragraph
    // close inserts a blank line between every bullet. Pull list items back
    // together; a blank line between bullets reads as separate paragraphs.
    .replace(/\n\n- /g, "\n- ")
    .trim();
}
