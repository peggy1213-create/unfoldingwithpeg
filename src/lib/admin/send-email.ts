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

/**
 * Renders a one-off admin email: plain text in, the site's branded shell out.
 *
 * Unlike an issue or the confirmation email, there is no fixed copy to
 * localize — the admin page lets Peggy type whatever she needs sent, so the
 * only structure imposed is turning blank-line-separated paragraphs into
 * `<p>` tags and escaping the rest.
 */
export function renderAdminEmail(subject: string, bodyText: string): RenderedEmail {
  const paragraphs = bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`,
    )
    .join("\n");

  const bodyHtml = `<div class="uwp-text" style="font-family:${FONTS.sans};font-size:17px;line-height:1.75;color:${LIGHT.text};">
${paragraphs}
</div>`;

  const footerHtml = `<p style="margin:0;">unfolding with Peg · <a href="${ORIGIN}/" style="color:${LIGHT.subtle};text-decoration:underline;">studiounfolding.cc</a></p>`;

  return {
    subject,
    html: shell({ lang: "en", preheader: subject, bodyHtml, footerHtml }),
    text: bodyText,
  };
}
