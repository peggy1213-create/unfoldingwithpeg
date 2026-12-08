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

const INK = "#1a1a1a";
const MUTED = "#6b6b6b";
const RULE = "#e5e5e5";
const LINK = "#1f5f8b";
const CODE_BG = "#f6f6f6";

/** tag -> the style declaration to set on it. */
const STYLES: Record<string, string> = {
  p: `margin:0 0 16px;line-height:1.7;color:${INK};`,
  a: `color:${LINK};text-decoration:underline;`,
  h1: `margin:32px 0 12px;font-size:24px;line-height:1.3;font-weight:700;color:${INK};`,
  h2: `margin:32px 0 12px;font-size:20px;line-height:1.35;font-weight:700;color:${INK};`,
  h3: `margin:24px 0 8px;font-size:17px;line-height:1.4;font-weight:600;color:${INK};`,
  h4: `margin:24px 0 8px;font-size:16px;font-weight:600;color:${INK};`,
  ul: "margin:0 0 16px;padding-left:24px;",
  ol: "margin:0 0 16px;padding-left:24px;",
  li: "margin:0 0 6px;line-height:1.7;",
  blockquote: `margin:16px 0;padding:4px 0 4px 16px;border-left:3px solid ${RULE};color:${MUTED};`,
  pre: `margin:0 0 16px;padding:12px;background:${CODE_BG};border-radius:6px;overflow-x:auto;font-size:14px;line-height:1.5;`,
  code: `background:${CODE_BG};padding:1px 4px;border-radius:3px;font-size:14px;`,
  hr: `border:0;border-top:1px solid ${RULE};margin:32px 0;`,
  img: "max-width:100%;height:auto;display:block;",
  table: "border-collapse:collapse;width:100%;margin:0 0 16px;font-size:15px;",
  th: `border:1px solid ${RULE};padding:8px;text-align:left;background:${CODE_BG};`,
  td: `border:1px solid ${RULE};padding:8px;`,
  strong: "font-weight:600;",
};

/**
 * `code` inside `pre` must not get the inline-code background and padding, so
 * the block case is normalised first and then skipped.
 */
function styleCodeBlocks(html: string): string {
  return html.replace(
    /<pre([^>]*)>\s*<code([^>]*)>/gi,
    (_match, preAttrs: string, codeAttrs: string) =>
      `<pre${preAttrs} style="${STYLES.pre}"><code${codeAttrs} style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:transparent;padding:0;">`,
  );
}

/**
 * Add `style="…"` to every occurrence of the listed tags.
 *
 * An element that already carries a `style` attribute is left alone: the
 * Markdown pipeline or the author put it there deliberately, and overwriting
 * it would be surprising.
 */
export function inlineEmailStyles(html: string): string {
  let out = styleCodeBlocks(html);

  for (const [tag, style] of Object.entries(STYLES)) {
    // `pre` and the `code` inside it are handled above.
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
