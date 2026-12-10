import { FONTS, LIGHT } from "../newsletter/brand-email";
import { isPlausibleEmail, normalizeEmail } from "../newsletter/email";
import { ORIGIN } from "../newsletter/strings";
import { escapeHtml, shell, type RenderedEmail } from "../newsletter/templates";

/**
 * Upper bound on recipients for one send (immediate or scheduled), each of
 * which is its own `mailer.send()` call — see the note on `recipients` in
 * db/newsletter-schema.ts. Sized against the Workers free plan's 50 external
 * subrequests per invocation, with room left for the handful of D1 calls
 * around it — the same ceiling the newsletter tick uses for a batch
 * (MAX_BATCH_FREE_PLAN in lib/newsletter/tick.ts). This is not a newsletter —
 * there is no queue to spread a larger list across several ticks — so a list
 * over the cap is rejected outright rather than silently truncated.
 */
export const ADMIN_EMAIL_MAX_RECIPIENTS = 40;

/**
 * Splits the "To" field into normalized, validated, deduplicated addresses.
 * Accepts commas, semicolons and newlines as separators, since whichever a
 * recipient list was copied from (a spreadsheet column, a line-per-address
 * note) is punctuated differently.
 */
export function parseRecipients(raw: string): {
  addresses: string[];
  invalid: string[];
} {
  const seen = new Set<string>();
  const addresses: string[] = [];
  const invalid: string[] = [];

  for (const part of raw.split(/[,;\n]+/)) {
    const email = normalizeEmail(part);
    if (!email) continue;
    if (!isPlausibleEmail(email)) {
      invalid.push(part.trim());
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    addresses.push(email);
  }

  return { addresses, invalid };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------
//
// A small, fixed subset — **bold**, *italic*, [text](url) links, and "- " /
// "1. " lists — not a Markdown parser. There is no code, no tables, no
// images, no nested lists: an admin email does not need them, and every one
// left out is a rule this function does not have to get right. The body
// textarea's toolbar in email.astro writes this same syntax, so the two stay
// in sync by construction rather than by a shared spec.
//
// Safety is structural rather than a sanitize-afterward step: a link's URL is
// pulled out and validated against the RAW text before anything is escaped
// (see renderInline), and bold/italic only ever wrap text that has already
// been through escapeHtml. The only tags this code can produce are the ones
// it writes literally — <p>, <ul>/<ol>/<li>, <strong>, <em>, <a>, <br> — so
// there is no HTML left to sanitize once it has run.

type Block =
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "paragraph"; text: string };

const BULLET_RE = /^[-*+]\s+/;
const NUMBERED_RE = /^\d+\.\s+/;

/** Splits on blank lines, then tells a list block (every line bulleted, or
 * every line numbered) from an ordinary paragraph. */
function parseBlocks(bodyText: string): Block[] {
  return bodyText
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk): Block => {
      const lines = chunk.split("\n");
      if (lines.every((l) => BULLET_RE.test(l))) {
        return {
          kind: "list",
          ordered: false,
          items: lines.map((l) => l.replace(BULLET_RE, "")),
        };
      }
      if (lines.every((l) => NUMBERED_RE.test(l))) {
        return {
          kind: "list",
          ordered: true,
          items: lines.map((l) => l.replace(NUMBERED_RE, "")),
        };
      }
      return { kind: "paragraph", text: chunk };
    });
}

const SAFE_LINK_SCHEMES = new Set(["http:", "https:", "mailto:"]);

function isSafeUrl(url: string): boolean {
  try {
    // A relative URL has no scheme; giving new URL() a dummy base is only to
    // read `.protocol` off it; it is never used to resolve a relative link,
    // and there is no document for one to be relative TO in an email anyway.
    return SAFE_LINK_SCHEMES.has(new URL(url, "https://studiounfolding.cc").protocol);
  } catch {
    return false;
  }
}

/**
 * Renders one line/paragraph of RAW (unescaped) text to inline HTML.
 *
 * Links are pulled out of the raw text and replaced with a placeholder
 * BEFORE escaping, and only re-inserted at the very end. Doing it in the
 * other order — escape first, then regex for `[text](url)` — would mean a
 * `&` in a query string had already become `&amp;`, which escapeHtml would
 * then mangle a second time inside the `href`; extracting first is what
 * keeps a URL's own characters out of every later pass.
 */
function renderInline(raw: string): string {
  const links: { label: string; url: string }[] = [];
  const withPlaceholders = raw.replace(
    /\[([^\]]+)\]\(([^()\s]+)\)/g,
    (_match, label: string, url: string) => {
      const token = `\u0000LINK${links.length}\u0000`;
      links.push({ label, url });
      return token;
    },
  );

  let html = escapeHtml(withPlaceholders)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");

  html = html.replace(/\u0000LINK(\d+)\u0000/g, (_match, i: string) => {
    const link = links[Number(i)];
    if (!link) return "";
    if (!isSafeUrl(link.url)) return escapeHtml(link.label);
    return `<a href="${escapeHtml(link.url)}" style="color:${LIGHT.link};text-decoration:underline;">${escapeHtml(link.label)}</a>`;
  });

  return html;
}

function renderBlocks(blocks: Block[]): string {
  return blocks
    .map((block) => {
      if (block.kind === "list") {
        const tag = block.ordered ? "ol" : "ul";
        const items = block.items
          .map((item) => `<li style="margin:0 0 4px;">${renderInline(item)}</li>`)
          .join("\n");
        return `<${tag} style="margin:0 0 16px;padding-left:20px;">${items}</${tag}>`;
      }
      return `<p style="margin:0 0 16px;">${renderInline(block.text)}</p>`;
    })
    .join("\n");
}

/**
 * Renders a one-off admin email: plain text (with the light formatting
 * above) in, the site's branded shell out.
 *
 * Unlike an issue or the confirmation email, there is no fixed copy to
 * localize — the admin page lets Peggy type whatever she needs sent.
 */
export function renderAdminEmail(subject: string, bodyText: string): RenderedEmail {
  const bodyHtml = `<div class="uwp-text" style="font-family:${FONTS.sans};font-size:17px;line-height:1.75;color:${LIGHT.text};">
${renderBlocks(parseBlocks(bodyText))}
</div>`;

  const footerHtml = `<p style="margin:0;">unfolding with Peg · <a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a></p>`;

  return {
    subject,
    html: shell({ lang: "en", preheader: subject, bodyHtml, footerHtml }),
    text: bodyText,
  };
}
