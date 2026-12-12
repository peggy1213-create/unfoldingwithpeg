import { isPlausibleEmail, normalizeEmail } from "../newsletter/email";
import { escapeHtml, type RenderedEmail } from "../newsletter/templates";
import { fetchSheetRows, googleServiceAccountFromEnv } from "./google-sheets";
import { extractPlaceholders } from "./personalize";
import type { AdminRecipient } from "./queries";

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

export interface PersonalizedSendInput {
  sheetUrl: string;
  /** Explicit tab name; defaults to the URL's gid, then the first tab. */
  sheetTab?: string;
  /** Explicit email-column header; defaults to auto-detecting "Email". */
  emailColumn?: string;
  /** The subject/body *templates* — checked for `{{Variable}}` placeholders
   * that don't match any column, before anything is sent. */
  subject: string;
  body: string;
}

export interface ResolvedPersonalizedSend {
  recipients: AdminRecipient[];
  headers: string[];
  sheetTitle: string;
}

/**
 * Fetches a Google Sheet and turns its rows into recipients, validating
 * along the way: every `{{Variable}}` in the subject/body must match a
 * column (or the built-in `Email`), every row needs a plausible address,
 * and the row count must fit the same cap a plain broadcast does. Thrown
 * errors carry a message meant to be shown to the admin verbatim — both the
 * send route and the preview route surface it the same way.
 */
export async function resolvePersonalizedSend(
  input: PersonalizedSendInput,
  env: Record<string, unknown>,
): Promise<ResolvedPersonalizedSend> {
  const config = googleServiceAccountFromEnv(env);
  if (!config) {
    throw new Error(
      "Google Sheets isn't configured — set GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.",
    );
  }

  const { rows, headers, sheetTitle } = await fetchSheetRows({
    sheetUrl: input.sheetUrl,
    sheetTab: input.sheetTab,
    emailColumn: input.emailColumn,
    config,
  });

  if (rows.length === 0) {
    throw new Error(`"${sheetTitle}" has no data rows.`);
  }
  if (rows.length > ADMIN_EMAIL_MAX_RECIPIENTS) {
    throw new Error(
      `${rows.length} rows found — ${ADMIN_EMAIL_MAX_RECIPIENTS} is the most one send can carry.`,
    );
  }

  const available = new Set([...headers.filter(Boolean), "Email"]);
  const used = [...extractPlaceholders(input.subject), ...extractPlaceholders(input.body)];
  const unknown = used.find((key) => !available.has(key));
  if (unknown) {
    throw new Error(
      `Unknown placeholder {{${unknown}}} — add a column with that name to the sheet, or fix the typo.`,
    );
  }

  const seen = new Set<string>();
  const recipients: AdminRecipient[] = [];
  let firstBadRow: number | null = null;
  let badRowCount = 0;

  rows.forEach((row, i) => {
    const email = normalizeEmail(row.to);
    if (!email || !isPlausibleEmail(email)) {
      firstBadRow ??= i + 2; // +1 for the header row, +1 to count from 1
      badRowCount++;
      return;
    }
    if (seen.has(email)) return; // duplicate address: first occurrence wins
    seen.add(email);
    recipients.push({ to: email, vars: row.vars });
  });

  if (firstBadRow !== null) {
    throw new Error(
      `Row ${firstBadRow} has no valid email address${badRowCount > 1 ? ` (and ${badRowCount - 1} more)` : ""}.`,
    );
  }
  if (recipients.length === 0) {
    throw new Error("No valid rows to send to.");
  }

  return { recipients, headers, sheetTitle };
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

/**
 * Plain, not branded — a deliberate difference from the newsletter's palette
 * in brand-email.ts. A masthead, card and accent bar read as a marketing
 * template, which is itself a signal Gmail's and Outlook's classifiers use
 * to file a message under Promotions rather than the inbox; a one-off admin
 * email is meant to read as a personal note, not an issue of the newsletter.
 */
const TEXT_COLOR = "#1a1a1a";
const LINK_COLOR = "#1155cc";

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
    return `<a href="${escapeHtml(link.url)}" style="color:${LINK_COLOR};text-decoration:underline;">${escapeHtml(link.label)}</a>`;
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
 * Minimal HTML shell — no masthead, no card, no footer. See the note on
 * TEXT_COLOR above for why: this is what makes the email look typed, not
 * templated. The system font stack is the one Apple Mail, Gmail and Outlook
 * compose a plain message in themselves, which is the point — nothing here
 * should look like it came from an email platform.
 */
function plainShell(bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title></title>
</head>
<body style="margin:0;padding:0;background:#ffffff;color:${TEXT_COLOR};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
<div style="max-width:600px;margin:0;padding:0;">
${bodyHtml}
</div>
</body>
</html>`;
}

/**
 * Renders a one-off admin email: plain text (with the light formatting
 * above) in, a plain HTML shell out — not the newsletter's branded one (see
 * plainShell) — and no List-Unsubscribe header (see the note on
 * unsubscribeUrl in lib/newsletter/ses.ts). Both exist so this reads as a
 * personal email rather than bulk mail, which is what keeps it out of
 * Gmail's Promotions tab.
 *
 * Unlike an issue or the confirmation email, there is no fixed copy to
 * localize — the admin page lets Peggy type whatever she needs sent.
 */
export function renderAdminEmail(subject: string, bodyText: string): RenderedEmail {
  const bodyHtml = renderBlocks(parseBlocks(bodyText));

  return {
    subject,
    html: plainShell(bodyHtml),
    text: bodyText,
  };
}
